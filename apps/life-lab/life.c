#include <stdint.h>

/* xapp_abi_v1 env imports */
extern double xapp_rand(void);
extern double xapp_now(void);
extern double xapp_sin(double x);
extern double xapp_cos(double x);
extern double xapp_sqrt(double x);
extern double xapp_atan2(double y, double x);
extern double xapp_pow(double a, double b);
extern double xapp_floor(double x);
extern double xapp_log(double x);
extern void xapp_beep(double freq, double duration_ms, int32_t wave_type, double volume);

#define GRID_W 160
#define GRID_H 120
#define GRID_N (GRID_W * GRID_H)

#define STATE_MAGIC   0x584C4946u /* "XLIF" */
#define STATE_VERSION 1u

#define MODE_LIFE  0u
#define MODE_BRAIN 1u
#define MODE_SAND  2u

/* Falling sand element IDs */
#define EL_EMPTY 0u
#define EL_SAND  1u
#define EL_WATER 2u
#define EL_STONE 3u
#define EL_FIRE  4u
#define EL_STEAM 5u

/* Brian's brain states */
#define BRAIN_DEAD   0u
#define BRAIN_DYING  1u
#define BRAIN_FIRING 2u

#define PRESET_CLEAR   0
#define PRESET_SOUP    1
#define PRESET_SPECIAL 2

#define LIFE_STEP_US  65000u /* ~15.4 gen/s */
#define BRAIN_STEP_US 75000u /* ~13.3 gen/s */
#define SAND_STEP_US  20000u /* ~50 ticks/s */

typedef struct {
  uint32_t magic;
  uint32_t version;
  uint32_t mode;
  uint32_t element;
  uint32_t brush;
  uint32_t generation;
  uint32_t live_count;
  uint32_t running;
  uint32_t rng_state;
  uint32_t tick_acc_us;
  uint32_t emitter_on;
  uint32_t frame_parity;
  uint32_t reserved[4];
  uint8_t grid[GRID_N];
  uint8_t age[GRID_N];
} LifeState;

/* Serializable contiguous simulation state (~38 KB) */
static LifeState g_state;

/* Scratch & framebuffer (excluded from serialized state) */
static uint32_t g_fb[GRID_N];
static uint8_t g_next_grid[GRID_N];
static uint8_t g_next_age[GRID_N];
static uint8_t g_moved[GRID_N];

/* Runtime input state */
static int32_t g_ptr_down = 0;
static int32_t g_ptr_buttons = 0;
static int32_t g_last_px = -1;
static int32_t g_last_py = -1;
static uint32_t g_sound_cd = 0;
static uint32_t g_initialized = 0;

static inline uint32_t pack_rgba(uint32_t r, uint32_t g, uint32_t b) {
  if (r > 255u) r = 255u;
  if (g > 255u) g = 255u;
  if (b > 255u) b = 255u;
  return 0xFF000000u | (b << 16) | (g << 8) | r;
}

static inline uint32_t lerp_u8(uint32_t a, uint32_t b, uint32_t t, uint32_t max_t) {
  return a + ((int32_t)(b - a) * (int32_t)t) / (int32_t)max_t;
}

static inline uint32_t rng_next(void) {
  uint32_t x = g_state.rng_state;
  if (x == 0u) x = 0xA3C59AC3u;
  x ^= x << 13;
  x ^= x >> 17;
  x ^= x << 5;
  g_state.rng_state = x;
  return x;
}

static inline int32_t clamp_i32(int32_t v, int32_t lo, int32_t hi) {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

static inline uint32_t idx_xy(int32_t x, int32_t y) {
  return (uint32_t)(y * GRID_W + x);
}

static inline void clear_grid(void) {
  for (int32_t i = 0; i < GRID_N; i++) {
    g_state.grid[i] = 0u;
    g_state.age[i] = 0u;
  }
  g_state.generation = 0u;
  g_state.live_count = 0u;
  g_state.tick_acc_us = 0u;
}

static void recount_live(void) {
  uint32_t count = 0u;
  if (g_state.mode == MODE_BRAIN) {
    for (int32_t i = 0; i < GRID_N; i++) {
      if (g_state.grid[i] == BRAIN_FIRING) count++;
    }
  } else {
    for (int32_t i = 0; i < GRID_N; i++) {
      if (g_state.grid[i] != 0u) count++;
    }
  }
  g_state.live_count = count;
}

static inline void set_cell_wrap(int32_t x, int32_t y, uint8_t val, uint8_t age) {
  while (x < 0) x += GRID_W;
  while (y < 0) y += GRID_H;
  x %= GRID_W;
  y %= GRID_H;
  uint32_t i = idx_xy(x, y);
  g_state.grid[i] = val;
  g_state.age[i] = age;
}

static void stamp_pattern(int32_t ox, int32_t oy, const char *pat, uint8_t val, uint8_t age) {
  int32_t x = ox;
  int32_t y = oy;
  for (const char *p = pat; *p; p++) {
    if (*p == '\n') {
      y++;
      x = ox;
    } else {
      if (*p == 'O' || *p == '#') {
        set_cell_wrap(x, y, val, age);
      }
      x++;
    }
  }
}

static void seed_gosper_gun(int32_t ox, int32_t oy, uint8_t age_base) {
  static const char *GUN =
    "........................O...........\n"
    "......................O.O...........\n"
    "............OO......OO............OO\n"
    "...........O...O....OO............OO\n"
    "OO........O.....O...OO..............\n"
    "OO........O...O.OO....O.O...........\n"
    "..........O.....O.......O...........\n"
    "...........O...O....................\n"
    "............OO......................";
  stamp_pattern(ox, oy, GUN, 1u, age_base);
}

static void seed_pulsar(int32_t ox, int32_t oy, uint8_t age_base) {
  static const char *PULSAR =
    "..OOO...OOO..\n"
    ".............\n"
    "O....O.O....O\n"
    "O....O.O....O\n"
    "O....O.O....O\n"
    "..OOO...OOO..\n"
    ".............\n"
    "..OOO...OOO..\n"
    "O....O.O....O\n"
    "O....O.O....O\n"
    "O....O.O....O\n"
    ".............\n"
    "..OOO...OOO..";
  stamp_pattern(ox, oy, PULSAR, 1u, age_base);
}

static void seed_lwss(int32_t ox, int32_t oy, uint8_t age_base) {
  static const char *LWSS =
    ".O..O\n"
    "O....\n"
    "O...O\n"
    "OOOO.";
  stamp_pattern(ox, oy, LWSS, 1u, age_base);
}

static void seed_r_pentomino(int32_t ox, int32_t oy, uint8_t age_base) {
  static const char *RP =
    ".OO\n"
    "OO.\n"
    ".O.";
  stamp_pattern(ox, oy, RP, 1u, age_base);
}

static void seed_glider(int32_t ox, int32_t oy, uint8_t age_base) {
  static const char *GL =
    ".O.\n"
    "..O\n"
    "OOO";
  stamp_pattern(ox, oy, GL, 1u, age_base);
}

static void step_life(void) {
  uint32_t live = 0u;
  for (int32_t y = 0; y < GRID_H; y++) {
    int32_t ym = (y == 0) ? (GRID_H - 1) : (y - 1);
    int32_t yp = (y == GRID_H - 1) ? 0 : (y + 1);
    int32_t rm = ym * GRID_W;
    int32_t r0 = y * GRID_W;
    int32_t rp = yp * GRID_W;

    for (int32_t x = 0; x < GRID_W; x++) {
      int32_t xm = (x == 0) ? (GRID_W - 1) : (x - 1);
      int32_t xp = (x == GRID_W - 1) ? 0 : (x + 1);

      uint32_t n =
        (uint32_t)(g_state.grid[rm + xm] != 0u) +
        (uint32_t)(g_state.grid[rm + x ] != 0u) +
        (uint32_t)(g_state.grid[rm + xp] != 0u) +
        (uint32_t)(g_state.grid[r0 + xm] != 0u) +
        (uint32_t)(g_state.grid[r0 + xp] != 0u) +
        (uint32_t)(g_state.grid[rp + xm] != 0u) +
        (uint32_t)(g_state.grid[rp + x ] != 0u) +
        (uint32_t)(g_state.grid[rp + xp] != 0u);

      int32_t i = r0 + x;
      uint8_t cur = g_state.grid[i];
      uint8_t a = g_state.age[i];

      if (cur != 0u) {
        if (n == 2u || n == 3u) {
          g_next_grid[i] = 1u;
          g_next_age[i] = (a < 254u) ? (uint8_t)(a + 1u) : 255u;
          live++;
        } else {
          g_next_grid[i] = 0u;
          /* Store subtle afterglow trail in dead age byte (1..48) */
          uint8_t trail = (a > 40u) ? 48u : (uint8_t)(18u + (a >> 1));
          g_next_age[i] = trail;
        }
      } else {
        if (n == 3u) {
          g_next_grid[i] = 1u;
          g_next_age[i] = 1u;
          live++;
        } else {
          g_next_grid[i] = 0u;
          g_next_age[i] = (a > 3u) ? (uint8_t)(a - 3u) : 0u;
        }
      }
    }
  }

  for (int32_t i = 0; i < GRID_N; i++) {
    g_state.grid[i] = g_next_grid[i];
    g_state.age[i] = g_next_age[i];
  }
  g_state.generation++;
  g_state.live_count = live;
}

static void step_brain(void) {
  uint32_t firing = 0u;
  for (int32_t y = 0; y < GRID_H; y++) {
    int32_t ym = (y == 0) ? (GRID_H - 1) : (y - 1);
    int32_t yp = (y == GRID_H - 1) ? 0 : (y + 1);
    int32_t rm = ym * GRID_W;
    int32_t r0 = y * GRID_W;
    int32_t rp = yp * GRID_W;

    for (int32_t x = 0; x < GRID_W; x++) {
      int32_t xm = (x == 0) ? (GRID_W - 1) : (x - 1);
      int32_t xp = (x == GRID_W - 1) ? 0 : (x + 1);

      int32_t i = r0 + x;
      uint8_t cur = g_state.grid[i];
      uint8_t a = g_state.age[i];

      if (cur == BRAIN_FIRING) {
        g_next_grid[i] = BRAIN_DYING;
        g_next_age[i] = 220u;
      } else if (cur == BRAIN_DYING) {
        g_next_grid[i] = BRAIN_DEAD;
        g_next_age[i] = 36u;
      } else {
        uint32_t n =
          (uint32_t)(g_state.grid[rm + xm] == BRAIN_FIRING) +
          (uint32_t)(g_state.grid[rm + x ] == BRAIN_FIRING) +
          (uint32_t)(g_state.grid[rm + xp] == BRAIN_FIRING) +
          (uint32_t)(g_state.grid[r0 + xm] == BRAIN_FIRING) +
          (uint32_t)(g_state.grid[r0 + xp] == BRAIN_FIRING) +
          (uint32_t)(g_state.grid[rp + xm] == BRAIN_FIRING) +
          (uint32_t)(g_state.grid[rp + x ] == BRAIN_FIRING) +
          (uint32_t)(g_state.grid[rp + xp] == BRAIN_FIRING);

        if (n == 2u) {
          g_next_grid[i] = BRAIN_FIRING;
          g_next_age[i] = 255u;
          firing++;
        } else {
          g_next_grid[i] = BRAIN_DEAD;
          g_next_age[i] = (a > 4u) ? (uint8_t)(a - 4u) : 0u;
        }
      }
    }
  }

  for (int32_t i = 0; i < GRID_N; i++) {
    g_state.grid[i] = g_next_grid[i];
    g_state.age[i] = g_next_age[i];
  }
  g_state.generation++;
  g_state.live_count = firing;
}

static inline void swap_cells(uint32_t a, uint32_t b) {
  uint8_t tg = g_state.grid[a];
  uint8_t ta = g_state.age[a];
  g_state.grid[a] = g_state.grid[b];
  g_state.age[a] = g_state.age[b];
  g_state.grid[b] = tg;
  g_state.age[b] = ta;
  g_moved[a] = 1u;
  g_moved[b] = 1u;
}

static void emit_fountain(void) {
  uint32_t t = g_state.generation;
  /* Left stream: shimmering golden sand pouring onto V-funnel */
  int32_t sx = 46 + (int32_t)((t >> 2) % 9u) - 4;
  for (int32_t dx = -1; dx <= 1; dx++) {
    int32_t px = clamp_i32(sx + dx, 1, GRID_W - 2);
    uint32_t i = idx_xy(px, 6);
    if (g_state.grid[i] == EL_EMPTY && (rng_next() & 3u) != 0u) {
      g_state.grid[i] = EL_SAND;
      g_state.age[i] = (uint8_t)(rng_next() & 0xFFu);
    }
  }
  /* Right stream: azure water cascading into the right basin */
  int32_t wx = 114 + (int32_t)(((t + 17u) >> 2) % 9u) - 4;
  for (int32_t dx = -1; dx <= 1; dx++) {
    int32_t px = clamp_i32(wx + dx, 1, GRID_W - 2);
    uint32_t i = idx_xy(px, 6);
    if (g_state.grid[i] == EL_EMPTY && (rng_next() & 1u) != 0u) {
      g_state.grid[i] = EL_WATER;
      g_state.age[i] = (uint8_t)(rng_next() & 0xFFu);
    }
  }
  /* Small center brazier campfire embers */
  if ((t & 1u) == 0u) {
    int32_t fx = 80 + (int32_t)(rng_next() % 9u) - 4;
    uint32_t fi = idx_xy(fx, 102);
    if (g_state.grid[fi] == EL_EMPTY || g_state.grid[fi] == EL_STEAM) {
      g_state.grid[fi] = EL_FIRE;
      g_state.age[fi] = (uint8_t)(90u + (rng_next() % 70u));
    }
  }
  /* Gentle overflow clear at bottom-most edges if sand completely fills */
  if ((t & 7u) == 0u) {
    uint32_t filled = 0u;
    for (int32_t x = 10; x < GRID_W - 10; x += 2) {
      if (g_state.grid[idx_xy(x, 22)] != EL_EMPTY) filled++;
    }
    if (filled > 48u) {
      g_state.emitter_on = 0u;
    }
  }
}

static void step_sand(void) {
  for (int32_t i = 0; i < GRID_N; i++) g_moved[i] = 0u;

  if (g_state.emitter_on) {
    emit_fountain();
  }

  uint32_t steam_events = 0u;
  uint32_t parity = g_state.frame_parity & 1u;

  /* Bottom-up pass for falling solids & liquids */
  for (int32_t y = GRID_H - 1; y >= 0; y--) {
    int32_t dir = ((y + (int32_t)parity) & 1) ? 1 : -1;
    int32_t start = (dir == 1) ? 0 : (GRID_W - 1);
    int32_t end = (dir == 1) ? GRID_W : -1;

    for (int32_t x = start; x != end; x += dir) {
      uint32_t i = idx_xy(x, y);
      if (g_moved[i]) continue;
      uint8_t el = g_state.grid[i];

      if (el == EL_SAND) {
        if (y < GRID_H - 1) {
          uint32_t down = idx_xy(x, y + 1);
          uint8_t del = g_state.grid[down];
          if (del == EL_EMPTY || del == EL_WATER || del == EL_STEAM) {
            swap_cells(i, down);
            continue;
          }
          int32_t sdir = (rng_next() & 1u) ? 1 : -1;
          int32_t d1x = x + sdir;
          int32_t d2x = x - sdir;
          if (d1x >= 0 && d1x < GRID_W) {
            uint32_t d1 = idx_xy(d1x, y + 1);
            uint8_t d1el = g_state.grid[d1];
            if (d1el == EL_EMPTY || d1el == EL_WATER || d1el == EL_STEAM) {
              swap_cells(i, d1);
              continue;
            }
          }
          if (d2x >= 0 && d2x < GRID_W) {
            uint32_t d2 = idx_xy(d2x, y + 1);
            uint8_t d2el = g_state.grid[d2];
            if (d2el == EL_EMPTY || d2el == EL_WATER || d2el == EL_STEAM) {
              swap_cells(i, d2);
              continue;
            }
          }
        }
      } else if (el == EL_WATER) {
        /* Shimmer phase */
        if ((rng_next() & 7u) == 0u) g_state.age[i]++;

        /* React with neighboring fire */
        int32_t extinguished = 0;
        const int32_t dx4[4] = { 0, 0, -1, 1 };
        const int32_t dy4[4] = { -1, 1, 0, 0 };
        for (int32_t k = 0; k < 4; k++) {
          int32_t nx = x + dx4[k];
          int32_t ny = y + dy4[k];
          if (nx >= 0 && nx < GRID_W && ny >= 0 && ny < GRID_H) {
            uint32_t ni = idx_xy(nx, ny);
            if (g_state.grid[ni] == EL_FIRE) {
              g_state.grid[ni] = EL_STEAM;
              g_state.age[ni] = (uint8_t)(70u + (rng_next() % 50u));
              g_moved[ni] = 1u;
              if ((rng_next() & 1u) == 0u) {
                g_state.grid[i] = EL_STEAM;
                g_state.age[i] = (uint8_t)(60u + (rng_next() % 40u));
                g_moved[i] = 1u;
                extinguished = 1;
              }
              steam_events++;
            }
          }
        }
        if (extinguished) continue;

        if (y < GRID_H - 1) {
          uint32_t down = idx_xy(x, y + 1);
          uint8_t del = g_state.grid[down];
          if (del == EL_EMPTY || del == EL_STEAM) {
            swap_cells(i, down);
            continue;
          }
          int32_t sdir = (rng_next() & 1u) ? 1 : -1;
          int32_t d1x = x + sdir;
          int32_t d2x = x - sdir;
          if (d1x >= 0 && d1x < GRID_W) {
            uint32_t d1 = idx_xy(d1x, y + 1);
            uint8_t d1el = g_state.grid[d1];
            if (d1el == EL_EMPTY || d1el == EL_STEAM) {
              swap_cells(i, d1);
              continue;
            }
          }
          if (d2x >= 0 && d2x < GRID_W) {
            uint32_t d2 = idx_xy(d2x, y + 1);
            uint8_t d2el = g_state.grid[d2];
            if (d2el == EL_EMPTY || d2el == EL_STEAM) {
              swap_cells(i, d2);
              continue;
            }
          }
        }

        /* Horizontal water spread (1..3 cells) */
        int32_t sdir = (rng_next() & 1u) ? 1 : -1;
        int32_t max_step = 1 + (int32_t)(rng_next() % 3u);
        int32_t moved_h = 0;
        for (int32_t s = 1; s <= max_step; s++) {
          int32_t nx = x + sdir * s;
          if (nx < 0 || nx >= GRID_W) break;
          uint32_t ni = idx_xy(nx, y);
          if (g_state.grid[ni] == EL_EMPTY && !g_moved[ni]) {
            swap_cells(i, ni);
            moved_h = 1;
            break;
          }
          if (g_state.grid[ni] != EL_WATER) break;
        }
        if (!moved_h) {
          sdir = -sdir;
          int32_t nx = x + sdir;
          if (nx >= 0 && nx < GRID_W) {
            uint32_t ni = idx_xy(nx, y);
            if (g_state.grid[ni] == EL_EMPTY && !g_moved[ni]) {
              swap_cells(i, ni);
            }
          }
        }
      }
    }
  }

  /* Top-down pass for rising fire & steam */
  for (int32_t y = 0; y < GRID_H; y++) {
    int32_t dir = ((y + (int32_t)parity) & 1) ? 1 : -1;
    int32_t start = (dir == 1) ? 0 : (GRID_W - 1);
    int32_t end = (dir == 1) ? GRID_W : -1;

    for (int32_t x = start; x != end; x += dir) {
      uint32_t i = idx_xy(x, y);
      if (g_moved[i]) continue;
      uint8_t el = g_state.grid[i];

      if (el == EL_FIRE) {
        uint8_t life = g_state.age[i];
        uint8_t decay = (uint8_t)(2u + (rng_next() % 5u));
        if (life <= decay) {
          if ((rng_next() & 3u) == 0u) {
            g_state.grid[i] = EL_STEAM;
            g_state.age[i] = (uint8_t)(42u + (rng_next() % 38u));
          } else {
            g_state.grid[i] = EL_EMPTY;
            g_state.age[i] = 0u;
          }
          g_moved[i] = 1u;
          continue;
        }
        g_state.age[i] = (uint8_t)(life - decay);

        /* Check water adjacency to turn fire into steam */
        int32_t hit_water = 0;
        const int32_t dx4[4] = { 0, 0, -1, 1 };
        const int32_t dy4[4] = { -1, 1, 0, 0 };
        for (int32_t k = 0; k < 4; k++) {
          int32_t nx = x + dx4[k];
          int32_t ny = y + dy4[k];
          if (nx >= 0 && nx < GRID_W && ny >= 0 && ny < GRID_H) {
            uint32_t ni = idx_xy(nx, ny);
            if (g_state.grid[ni] == EL_WATER) {
              g_state.grid[i] = EL_STEAM;
              g_state.age[i] = (uint8_t)(72u + (rng_next() % 52u));
              if ((rng_next() & 3u) == 0u) {
                g_state.grid[ni] = EL_STEAM;
                g_state.age[ni] = (uint8_t)(58u + (rng_next() % 34u));
              }
              g_moved[i] = 1u;
              hit_water = 1;
              steam_events++;
              break;
            }
          }
        }
        if (hit_water) continue;

        /* Rise with flicker drift */
        if (y > 0) {
          int32_t drift = (int32_t)(rng_next() % 3u) - 1;
          int32_t nx = clamp_i32(x + drift, 0, GRID_W - 1);
          uint32_t up = idx_xy(nx, y - 1);
          if (g_state.grid[up] == EL_EMPTY || g_state.grid[up] == EL_STEAM) {
            swap_cells(i, up);
          } else {
            uint32_t up0 = idx_xy(x, y - 1);
            if (g_state.grid[up0] == EL_EMPTY) {
              swap_cells(i, up0);
            }
          }
        } else {
          g_state.grid[i] = EL_EMPTY;
          g_state.age[i] = 0u;
        }
      } else if (el == EL_STEAM) {
        uint8_t life = g_state.age[i];
        uint8_t decay = (uint8_t)(1u + (rng_next() & 1u));
        if (life <= decay) {
          g_state.grid[i] = EL_EMPTY;
          g_state.age[i] = 0u;
          g_moved[i] = 1u;
          continue;
        }
        g_state.age[i] = (uint8_t)(life - decay);

        if (y > 0) {
          int32_t drift = (int32_t)(rng_next() % 3u) - 1;
          int32_t nx = clamp_i32(x + drift, 0, GRID_W - 1);
          uint32_t up = idx_xy(nx, y - 1);
          if (g_state.grid[up] == EL_EMPTY && !g_moved[up]) {
            swap_cells(i, up);
            continue;
          }
        }
        int32_t sdir = (rng_next() & 1u) ? 1 : -1;
        int32_t nx = x + sdir;
        if (nx >= 0 && nx < GRID_W) {
          uint32_t side = idx_xy(nx, y);
          if (g_state.grid[side] == EL_EMPTY && !g_moved[side]) {
            swap_cells(i, side);
          }
        }
      }
    }
  }

  g_state.frame_parity ^= 1u;
  g_state.generation++;
  recount_live();

  if (steam_events > 0u && g_sound_cd == 0u) {
    xapp_beep(1100.0 + (double)(rng_next() % 600u), 24.0, 2, 0.015);
    g_sound_cd = 12u;
  }
}

static void draw_line_stone(int32_t x0, int32_t y0, int32_t x1, int32_t y1, int32_t thickness) {
  int32_t dx = (x1 >= x0) ? (x1 - x0) : (x0 - x1);
  int32_t sx = (x0 < x1) ? 1 : -1;
  int32_t dy = (y1 >= y0) ? (y0 - y1) : (y1 - y0);
  int32_t sy = (y0 < y1) ? 1 : -1;
  int32_t err = dx + dy;
  for (;;) {
    for (int32_t oy = -thickness; oy <= thickness; oy++) {
      for (int32_t ox = -thickness; ox <= thickness; ox++) {
        int32_t px = x0 + ox;
        int32_t py = y0 + oy;
        if (px >= 0 && px < GRID_W && py >= 0 && py < GRID_H) {
          uint32_t i = idx_xy(px, py);
          g_state.grid[i] = EL_STONE;
          g_state.age[i] = (uint8_t)((px * 37 + py * 17 + (int32_t)(rng_next() & 31u)) & 0xFF);
        }
      }
    }
    if (x0 == x1 && y0 == y1) break;
    int32_t e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

static void apply_brush(int32_t cx, int32_t cy, int32_t erase) {
  int32_t r = (int32_t)g_state.brush - 1;
  if (r < 0) r = 0;
  int32_t r2 = r * r + r;

  uint8_t target_el = erase ? 0u : (uint8_t)g_state.element;

  for (int32_t dy = -r; dy <= r; dy++) {
    int32_t py = cy + dy;
    if (py < 0 || py >= GRID_H) continue;
    for (int32_t dx = -r; dx <= r; dx++) {
      int32_t px = cx + dx;
      if (px < 0 || px >= GRID_W) continue;
      if (r > 0 && dx * dx + dy * dy > r2) continue;

      uint32_t i = idx_xy(px, py);
      if (g_state.mode == MODE_LIFE) {
        if (erase || target_el == EL_EMPTY) {
          g_state.grid[i] = 0u;
          g_state.age[i] = 0u;
        } else {
          g_state.grid[i] = 1u;
          g_state.age[i] = 1u;
        }
      } else if (g_state.mode == MODE_BRAIN) {
        if (erase || target_el == EL_EMPTY) {
          g_state.grid[i] = BRAIN_DEAD;
          g_state.age[i] = 0u;
        } else {
          g_state.grid[i] = BRAIN_FIRING;
          g_state.age[i] = 255u;
        }
      } else {
        if (erase || target_el == EL_EMPTY) {
          g_state.grid[i] = EL_EMPTY;
          g_state.age[i] = 0u;
        } else if (target_el == EL_STONE) {
          g_state.grid[i] = EL_STONE;
          g_state.age[i] = (uint8_t)((px * 29 + py * 13 + (int32_t)(rng_next() & 31u)) & 0xFF);
        } else if (target_el == EL_SAND) {
          if (g_state.grid[i] == EL_EMPTY || g_state.grid[i] == EL_WATER || g_state.grid[i] == EL_STEAM) {
            if (r == 0 || (rng_next() & 3u) != 0u) {
              g_state.grid[i] = EL_SAND;
              g_state.age[i] = (uint8_t)(rng_next() & 0xFFu);
            }
          }
        } else if (target_el == EL_WATER) {
          if (g_state.grid[i] == EL_EMPTY || g_state.grid[i] == EL_STEAM) {
            g_state.grid[i] = EL_WATER;
            g_state.age[i] = (uint8_t)(rng_next() & 0xFFu);
          }
        } else if (target_el == EL_FIRE) {
          if (g_state.grid[i] != EL_STONE) {
            g_state.grid[i] = EL_FIRE;
            g_state.age[i] = (uint8_t)(95u + (rng_next() % 110u));
          }
        }
      }
    }
  }
  recount_live();
}

static void paint_stroke(int32_t x0, int32_t y0, int32_t x1, int32_t y1, int32_t erase) {
  int32_t dx = (x1 >= x0) ? (x1 - x0) : (x0 - x1);
  int32_t sx = (x0 < x1) ? 1 : -1;
  int32_t dy = (y1 >= y0) ? (y0 - y1) : (y1 - y0);
  int32_t sy = (y0 < y1) ? 1 : -1;
  int32_t err = dx + dy;
  for (;;) {
    apply_brush(x0, y0, erase);
    if (x0 == x1 && y0 == y1) break;
    int32_t e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

static void apply_preset_internal(int32_t preset) {
  clear_grid();
  g_state.emitter_on = 0u;

  if (preset == PRESET_CLEAR) {
    return;
  }

  if (g_state.mode == MODE_LIFE) {
    if (preset == PRESET_SOUP) {
      for (int32_t y = 0; y < GRID_H; y++) {
        for (int32_t x = 0; x < GRID_W; x++) {
          uint32_t r = rng_next();
          /* Slightly richer density near the center for dramatic evolution */
          int32_t dx = x - GRID_W / 2;
          int32_t dy = y - GRID_H / 2;
          int32_t dist2 = dx * dx + dy * dy;
          uint32_t thresh = (dist2 < 2400) ? 35u : 22u;
          if ((r % 100u) < thresh) {
            uint32_t i = idx_xy(x, y);
            g_state.grid[i] = 1u;
            g_state.age[i] = (uint8_t)(1u + (r & 127u));
          }
        }
      }
      for (int32_t s = 0; s < 10; s++) step_life();
    } else {
      /* Preset 2: Glider Gun + Pulsars + LWSS + R-pentomino */
      seed_gosper_gun(10, 12, 12u);
      seed_gosper_gun(96, 8, 60u);
      seed_pulsar(22, 68, 95u);
      seed_pulsar(122, 66, 145u);
      seed_lwss(74, 24, 30u);
      seed_lwss(70, 96, 18u);
      seed_r_pentomino(80, 58, 2u);
      seed_glider(58, 44, 8u);
      seed_glider(108, 48, 20u);
      /* Warm-up so the age ramp already shines cyan -> emerald -> gold on frame 1 */
      for (int32_t s = 0; s < 26; s++) step_life();
    }
  } else if (g_state.mode == MODE_BRAIN) {
    if (preset == PRESET_SOUP) {
      for (int32_t y = 0; y < GRID_H; y++) {
        for (int32_t x = 0; x < GRID_W; x++) {
          uint32_t r = rng_next() % 100u;
          uint32_t i = idx_xy(x, y);
          if (r < 14u) {
            g_state.grid[i] = BRAIN_FIRING;
            g_state.age[i] = 255u;
          } else if (r < 22u) {
            g_state.grid[i] = BRAIN_DYING;
            g_state.age[i] = 180u;
          }
        }
      }
      for (int32_t s = 0; s < 6; s++) step_brain();
    } else {
      /* Symmetric spark rings & oscillator seeds */
      int32_t cx = GRID_W / 2;
      int32_t cy = GRID_H / 2;
      for (int32_t a = -18; a <= 18; a += 6) {
        set_cell_wrap(cx + a, cy - 2, BRAIN_FIRING, 255u);
        set_cell_wrap(cx + a + 1, cy - 2, BRAIN_FIRING, 255u);
        set_cell_wrap(cx + a, cy + 2, BRAIN_FIRING, 255u);
        set_cell_wrap(cx + a + 1, cy + 2, BRAIN_FIRING, 255u);
      }
      for (int32_t r = -12; r <= 12; r += 8) {
        set_cell_wrap(cx - 38, cy + r, BRAIN_FIRING, 255u);
        set_cell_wrap(cx - 37, cy + r, BRAIN_FIRING, 255u);
        set_cell_wrap(cx + 38, cy + r, BRAIN_FIRING, 255u);
        set_cell_wrap(cx + 37, cy + r, BRAIN_FIRING, 255u);
      }
      set_cell_wrap(cx - 20, cy - 26, BRAIN_FIRING, 255u);
      set_cell_wrap(cx - 19, cy - 25, BRAIN_FIRING, 255u);
      set_cell_wrap(cx + 20, cy - 26, BRAIN_FIRING, 255u);
      set_cell_wrap(cx + 19, cy - 25, BRAIN_FIRING, 255u);
      set_cell_wrap(cx - 20, cy + 26, BRAIN_FIRING, 255u);
      set_cell_wrap(cx - 19, cy + 25, BRAIN_FIRING, 255u);
      set_cell_wrap(cx + 20, cy + 26, BRAIN_FIRING, 255u);
      set_cell_wrap(cx + 19, cy + 25, BRAIN_FIRING, 255u);
      for (int32_t s = 0; s < 14; s++) step_brain();
    }
  } else {
    /* Falling Sand Sandbox */
    if (preset == PRESET_SOUP) {
      /* Layered colorful sandbox: stone shelves, sand dunes, water pools, embers */
      draw_line_stone(0, GRID_H - 3, GRID_W - 1, GRID_H - 3, 2);
      draw_line_stone(18, 44, 58, 56, 1);
      draw_line_stone(102, 56, 142, 44, 1);
      draw_line_stone(56, 82, 104, 82, 1);
      for (int32_t y = 12; y < 78; y++) {
        for (int32_t x = 10; x < GRID_W - 10; x++) {
          uint32_t i = idx_xy(x, y);
          if (g_state.grid[i] != EL_EMPTY) continue;
          uint32_t r = rng_next() % 100u;
          if (r < 12u) {
            g_state.grid[i] = EL_SAND;
            g_state.age[i] = (uint8_t)(rng_next() & 0xFFu);
          } else if (r < 18u) {
            g_state.grid[i] = EL_WATER;
            g_state.age[i] = (uint8_t)(rng_next() & 0xFFu);
          } else if (r == 19u && y > 40) {
            g_state.grid[i] = EL_FIRE;
            g_state.age[i] = (uint8_t)(110u + (rng_next() % 90u));
          }
        }
      }
      for (int32_t s = 0; s < 18; s++) step_sand();
    } else {
      /* Preset 2: Sand Funnel & Pool with active dual fountains + campfire */
      /* Side walls & floor */
      draw_line_stone(0, GRID_H - 3, GRID_W - 1, GRID_H - 3, 2);
      draw_line_stone(1, 30, 1, GRID_H - 3, 1);
      draw_line_stone(GRID_W - 2, 30, GRID_W - 2, GRID_H - 3, 1);

      /* Left sand V-funnel */
      draw_line_stone(20, 24, 42, 50, 1);
      draw_line_stone(70, 24, 50, 50, 1);
      /* Deflector ramp below left funnel */
      draw_line_stone(28, 70, 62, 82, 1);

      /* Right water cascade terraces */
      draw_line_stone(90, 26, 138, 42, 1);
      draw_line_stone(102, 58, 146, 52, 1);

      /* Central brazier hearth */
      draw_line_stone(70, 104, 90, 104, 1);
      draw_line_stone(70, 99, 70, 104, 1);
      draw_line_stone(90, 99, 90, 104, 1);

      /* Basin divider walls for shimmering pool on right */
      draw_line_stone(100, 88, 100, GRID_H - 4, 1);

      /* Pre-fill shimmering water pool on right */
      for (int32_t y = 96; y < GRID_H - 5; y++) {
        for (int32_t x = 103; x < GRID_W - 4; x++) {
          uint32_t i = idx_xy(x, y);
          if (g_state.grid[i] == EL_EMPTY) {
            g_state.grid[i] = EL_WATER;
            g_state.age[i] = (uint8_t)(rng_next() & 0xFFu);
          }
        }
      }

      /* Pre-fill golden sand pile on left */
      for (int32_t y = 92; y < GRID_H - 5; y++) {
        int32_t span = (y - 88) * 2;
        for (int32_t x = 44 - span / 2; x < 44 + span / 2; x++) {
          if (x > 4 && x < 68) {
            uint32_t i = idx_xy(x, y);
            if (g_state.grid[i] == EL_EMPTY) {
              g_state.grid[i] = EL_SAND;
              g_state.age[i] = (uint8_t)(rng_next() & 0xFFu);
            }
          }
        }
      }

      /* Active dual emitter fountain */
      g_state.emitter_on = 1u;

      /* Warm up physics so cascades are visibly mid-air on frame 1 */
      for (int32_t s = 0; s < 75; s++) step_sand();
    }
  }
  recount_live();
}

static inline uint32_t color_life(uint8_t val, uint8_t age, int32_t x, int32_t y) {
  if (val == 0u) {
    /* Subtle dark lab grid + fading cyan-indigo afterglow trail */
    uint32_t bg_r = 7u;
    uint32_t bg_g = 11u;
    uint32_t bg_b = 21u;
    if ((x & 7) == 0 && (y & 7) == 0) {
      bg_r += 6u;
      bg_g += 9u;
      bg_b += 14u;
    }
    if (age > 0u) {
      uint32_t t = (uint32_t)age;
      if (t > 48u) t = 48u;
      bg_r += (t * 14u) / 48u;
      bg_g += (t * 48u) / 48u;
      bg_b += (t * 86u) / 48u;
    }
    return pack_rgba(bg_r, bg_g, bg_b);
  }

  /* Vibrant age ramp: electric cyan -> neon emerald -> warm gold */
  if (age < 12u) {
    uint32_t t = (uint32_t)age;
    return pack_rgba(
      lerp_u8(120u, 0u, t, 12u),
      lerp_u8(255u, 232u, t, 12u),
      255u
    );
  } else if (age < 48u) {
    uint32_t t = (uint32_t)(age - 12u);
    return pack_rgba(
      lerp_u8(0u, 26u, t, 36u),
      lerp_u8(232u, 255u, t, 36u),
      lerp_u8(255u, 118u, t, 36u)
    );
  } else if (age < 110u) {
    uint32_t t = (uint32_t)(age - 48u);
    return pack_rgba(
      lerp_u8(26u, 255u, t, 62u),
      lerp_u8(255u, 214u, t, 62u),
      lerp_u8(118u, 38u, t, 62u)
    );
  } else {
    uint32_t t = (uint32_t)(age - 110u);
    if (t > 145u) t = 145u;
    return pack_rgba(
      255u,
      lerp_u8(214u, 152u, t, 145u),
      lerp_u8(38u, 44u, t, 145u)
    );
  }
}

static inline uint32_t color_brain(uint8_t val, uint8_t age, int32_t x, int32_t y) {
  if (val == BRAIN_FIRING) {
    /* Luminous white/electric cyan */
    uint32_t shimmer = ((uint32_t)(x + y + (int32_t)g_state.generation) & 7u) * 3u;
    return pack_rgba(215u + shimmer, 252u, 255u);
  } else if (val == BRAIN_DYING) {
    /* Rich indigo / electric blue */
    return pack_rgba(52u, 78u, 232u);
  } else {
    /* Dark slate with soft indigo memory trail */
    uint32_t bg_r = 10u;
    uint32_t bg_g = 14u;
    uint32_t bg_b = 26u;
    if ((x & 7) == 0 && (y & 7) == 0) {
      bg_r += 4u;
      bg_g += 6u;
      bg_b += 10u;
    }
    if (age > 0u) {
      uint32_t t = (age > 36u) ? 36u : (uint32_t)age;
      bg_r += (t * 22u) / 36u;
      bg_g += (t * 16u) / 36u;
      bg_b += (t * 68u) / 36u;
    }
    return pack_rgba(bg_r, bg_g, bg_b);
  }
}

static inline uint32_t color_sand(uint8_t el, uint8_t age, int32_t x, int32_t y) {
  if (el == EL_EMPTY) {
    uint32_t grad = (uint32_t)(y * 14 / GRID_H);
    uint32_t r = 8u + grad / 3u;
    uint32_t g = 12u + grad / 2u;
    uint32_t b = 22u + grad;
    if ((x & 15) == 0 && (y & 15) == 0) {
      r += 4u; g += 5u; b += 8u;
    }
    return pack_rgba(r, g, b);
  }
  if (el == EL_SAND) {
    /* Warm golden/amber/ochre speckled sand */
    int32_t v = (int32_t)(age & 31u) - 16;
    return pack_rgba(
      (uint32_t)clamp_i32(236 + v, 195, 255),
      (uint32_t)clamp_i32(190 + v, 145, 232),
      (uint32_t)clamp_i32(82 + (v >> 1), 50, 125)
    );
  }
  if (el == EL_WATER) {
    /* Shimmering electric azure/cyan water */
    uint32_t wave = ((uint32_t)age + (uint32_t)(x * 3) + g_state.generation) & 31u;
    uint32_t hi = (wave < 16u) ? wave : (31u - wave);
    return pack_rgba(
      24u + hi * 2u,
      142u + hi * 4u,
      235u + (hi >> 1)
    );
  }
  if (el == EL_STONE) {
    /* Textured slate granite */
    uint32_t v = (uint32_t)(age & 31u);
    uint32_t base = 92u + v;
    return pack_rgba(base, base + 4u, base + 12u);
  }
  if (el == EL_FIRE) {
    /* Hot flickering white -> yellow -> orange -> crimson */
    uint32_t h = age;
    if (h > 130u) {
      return pack_rgba(255u, 245u, 150u + ((h - 130u) & 63u));
    } else if (h > 75u) {
      uint32_t t = h - 75u;
      return pack_rgba(255u, lerp_u8(120u, 235u, t, 55u), lerp_u8(16u, 90u, t, 55u));
    } else {
      return pack_rgba(lerp_u8(140u, 255u, h, 75u), lerp_u8(18u, 118u, h, 75u), 8u);
    }
  }
  /* EL_STEAM: soft misty blue-grey fading smoothly */
  uint32_t s = (age > 110u) ? 110u : (uint32_t)age;
  uint32_t base_r = 12u + (s * 140u) / 110u;
  uint32_t base_g = 18u + (s * 150u) / 110u;
  uint32_t base_b = 30u + (s * 162u) / 110u;
  return pack_rgba(base_r, base_g, base_b);
}

static void init_fresh_state(void) {
  uint32_t seed = 0x51A7BEEFu ^ (uint32_t)(xapp_now() * 1000.0);
  if (seed == 0u) seed = 0x12345678u;

  g_state.magic = STATE_MAGIC;
  g_state.version = STATE_VERSION;
  g_state.mode = MODE_LIFE;
  g_state.element = EL_SAND;
  g_state.brush = 3u;
  g_state.generation = 0u;
  g_state.live_count = 0u;
  g_state.running = 1u;
  g_state.rng_state = seed;
  g_state.tick_acc_us = 0u;
  g_state.emitter_on = 0u;
  g_state.frame_parity = 0u;
  for (int32_t i = 0; i < 4; i++) g_state.reserved[i] = 0u;

  apply_preset_internal(PRESET_SPECIAL);
}

static void sanitize_state(void) {
  if (g_state.mode > MODE_SAND) g_state.mode = MODE_LIFE;
  if (g_state.element > EL_FIRE) g_state.element = EL_SAND;
  if (g_state.brush < 1u) g_state.brush = 1u;
  if (g_state.brush > 8u) g_state.brush = 8u;
  if (g_state.rng_state == 0u) g_state.rng_state = 0xCAFEBABEu;
  g_state.running = g_state.running ? 1u : 0u;
  g_state.emitter_on = g_state.emitter_on ? 1u : 0u;
  uint8_t max_cell = (g_state.mode == MODE_LIFE) ? 1u :
                     (g_state.mode == MODE_BRAIN) ? 2u : 5u;
  for (int32_t i = 0; i < GRID_N; i++) {
    if (g_state.grid[i] > max_cell) g_state.grid[i] = 0u;
  }
  recount_live();
}

static void advance_once(void) {
  if (g_state.mode == MODE_LIFE) {
    step_life();
  } else if (g_state.mode == MODE_BRAIN) {
    step_brain();
  } else {
    step_sand();
  }
}

/* ==================== Exported xapp_abi_v1 ==================== */

__attribute__((export_name("xapp_init")))
void xapp_init(int32_t width, int32_t height) {
  (void)width;
  (void)height;
  g_ptr_down = 0;
  g_ptr_buttons = 0;
  g_last_px = -1;
  g_last_py = -1;
  g_sound_cd = 0u;
  init_fresh_state();
  g_initialized = 1u;
}

__attribute__((export_name("xapp_reset")))
void xapp_reset(void) {
  g_ptr_down = 0;
  g_ptr_buttons = 0;
  g_last_px = -1;
  g_last_py = -1;
  g_sound_cd = 0u;
  init_fresh_state();
}

__attribute__((export_name("xapp_step")))
void xapp_step(double dt_ms) {
  if (!g_initialized) {
    init_fresh_state();
    g_initialized = 1u;
  }
  if (g_sound_cd > 0u) g_sound_cd--;
  if (!g_state.running) return;

  if (dt_ms < 0.0) dt_ms = 0.0;
  if (dt_ms > 100.0) dt_ms = 100.0;

  uint32_t add_us = (uint32_t)(dt_ms * 1000.0);
  g_state.tick_acc_us += add_us;

  uint32_t step_us = (g_state.mode == MODE_LIFE) ? LIFE_STEP_US :
                     (g_state.mode == MODE_BRAIN) ? BRAIN_STEP_US : SAND_STEP_US;

  int32_t max_steps = 4;
  while (g_state.tick_acc_us >= step_us && max_steps-- > 0) {
    g_state.tick_acc_us -= step_us;
    advance_once();
  }
  if (g_state.tick_acc_us > step_us * 4u) {
    g_state.tick_acc_us = 0u;
  }
}

__attribute__((export_name("xapp_render")))
void xapp_render(void) {
  uint32_t mode = g_state.mode;
  for (int32_t y = 0; y < GRID_H; y++) {
    int32_t row = y * GRID_W;
    for (int32_t x = 0; x < GRID_W; x++) {
      int32_t i = row + x;
      uint8_t val = g_state.grid[i];
      uint8_t age = g_state.age[i];
      if (mode == MODE_LIFE) {
        g_fb[i] = color_life(val, age, x, y);
      } else if (mode == MODE_BRAIN) {
        g_fb[i] = color_brain(val, age, x, y);
      } else {
        g_fb[i] = color_sand(val, age, x, y);
      }
    }
  }
}

__attribute__((export_name("xapp_on_key")))
void xapp_on_key(int32_t key_code, int32_t down) {
  if (!down) return;

  if (key_code == 32) {
    /* Space: seed a burst right in the middle & advance immediately */
    int32_t cx = GRID_W / 2 + (int32_t)(rng_next() % 41u) - 20;
    int32_t cy = GRID_H / 2 + (int32_t)(rng_next() % 31u) - 15;
    if (g_state.mode == MODE_LIFE) {
      seed_r_pentomino(cx, cy, 1u);
      seed_glider(cx + 8, cy - 8, 1u);
    } else if (g_state.mode == MODE_BRAIN) {
      for (int32_t d = -3; d <= 3; d++) {
        set_cell_wrap(cx + d, cy, BRAIN_FIRING, 255u);
        set_cell_wrap(cx, cy + d, BRAIN_FIRING, 255u);
      }
    } else {
      uint32_t old_brush = g_state.brush;
      g_state.brush = 5u;
      apply_brush(cx, clamp_i32(cy, 12, 55), 0);
      g_state.brush = old_brush;
    }
    advance_once();
    xapp_beep(480.0, 28.0, 3, 0.03);
  } else if (key_code == 48 || key_code == 69) { /* '0' or 'E' */
    g_state.element = EL_EMPTY;
  } else if (key_code == 49) { /* '1' Sand */
    g_state.element = EL_SAND;
  } else if (key_code == 50) { /* '2' Water */
    g_state.element = EL_WATER;
  } else if (key_code == 51) { /* '3' Stone */
    g_state.element = EL_STONE;
  } else if (key_code == 52) { /* '4' Fire */
    g_state.element = EL_FIRE;
  } else if (key_code == 77) { /* 'M' cycle mode */
    int32_t next_mode = (int32_t)((g_state.mode + 1u) % 3u);
    g_state.mode = (uint32_t)next_mode;
    apply_preset_internal(PRESET_SPECIAL);
    xapp_beep(340.0 + next_mode * 110.0, 40.0, 0, 0.03);
  } else if (key_code == 67) { /* 'C' clear */
    apply_preset_internal(PRESET_CLEAR);
  } else if (key_code == 82) { /* 'R' random soup */
    apply_preset_internal(PRESET_SOUP);
  } else if (key_code == 71) { /* 'G' special preset */
    apply_preset_internal(PRESET_SPECIAL);
  } else if (key_code == 219) { /* '[' smaller brush */
    if (g_state.brush > 1u) g_state.brush--;
  } else if (key_code == 221) { /* ']' larger brush */
    if (g_state.brush < 8u) g_state.brush++;
  }
}

__attribute__((export_name("xapp_on_pointer")))
void xapp_on_pointer(int32_t x, int32_t y, int32_t buttons, int32_t event_type) {
  int32_t px = clamp_i32(x, 0, GRID_W - 1);
  int32_t py = clamp_i32(y, 0, GRID_H - 1);

  if (event_type == 3) {
    /* Wheel adjusts brush size */
    if (buttons > 0 && g_state.brush < 8u) g_state.brush++;
    else if (buttons < 0 && g_state.brush > 1u) g_state.brush--;
    return;
  }

  if (event_type == 1) {
    /* Pointer down */
    g_ptr_down = 1;
    g_ptr_buttons = buttons;
    g_last_px = px;
    g_last_py = py;
    int32_t erase = (buttons & 2) ? 1 : 0;
    apply_brush(px, py, erase);
  } else if (event_type == 0) {
    /* Pointer move */
    if (g_ptr_down || buttons != 0) {
      int32_t eff_buttons = (buttons != 0) ? buttons : g_ptr_buttons;
      int32_t erase = (eff_buttons & 2) ? 1 : 0;
      if (g_last_px >= 0 && g_last_py >= 0) {
        paint_stroke(g_last_px, g_last_py, px, py, erase);
      } else {
        apply_brush(px, py, erase);
      }
      g_last_px = px;
      g_last_py = py;
    }
  } else if (event_type == 2) {
    /* Pointer up */
    g_ptr_down = 0;
    g_ptr_buttons = 0;
    g_last_px = -1;
    g_last_py = -1;
  }
}

__attribute__((export_name("xapp_get_framebuffer_ptr")))
int32_t xapp_get_framebuffer_ptr(void) {
  return (int32_t)(uintptr_t)g_fb;
}

__attribute__((export_name("xapp_get_framebuffer_width")))
int32_t xapp_get_framebuffer_width(void) {
  return GRID_W;
}

__attribute__((export_name("xapp_get_framebuffer_height")))
int32_t xapp_get_framebuffer_height(void) {
  return GRID_H;
}

__attribute__((export_name("xapp_get_state_ptr")))
int32_t xapp_get_state_ptr(void) {
  return (int32_t)(uintptr_t)&g_state;
}

__attribute__((export_name("xapp_get_state_size")))
int32_t xapp_get_state_size(void) {
  return (int32_t)sizeof(LifeState);
}

__attribute__((export_name("xapp_load_state")))
void xapp_load_state(int32_t ptr, int32_t len) {
  if (ptr == 0 || len != (int32_t)sizeof(LifeState)) {
    /* Reject mismatched size cleanly; ensure valid running state */
    if (g_state.magic != STATE_MAGIC || g_state.version != STATE_VERSION) {
      init_fresh_state();
    }
    return;
  }

  const uint8_t *src = (const uint8_t *)(uintptr_t)ptr;
  LifeState *dst = &g_state;

  /* Read magic & version first safely (handles in-place load from xapp.js) */
  uint32_t magic = (uint32_t)src[0] | ((uint32_t)src[1] << 8) |
                   ((uint32_t)src[2] << 16) | ((uint32_t)src[3] << 24);
  uint32_t ver = (uint32_t)src[4] | ((uint32_t)src[5] << 8) |
                 ((uint32_t)src[6] << 16) | ((uint32_t)src[7] << 24);

  if (magic != STATE_MAGIC || ver != STATE_VERSION) {
    if (src == (const uint8_t *)dst || g_state.magic != STATE_MAGIC || g_state.version != STATE_VERSION) {
      init_fresh_state();
    }
    return;
  }

  if (src != (const uint8_t *)dst) {
    uint8_t *out = (uint8_t *)dst;
    for (int32_t i = 0; i < len; i++) {
      out[i] = src[i];
    }
  }
  sanitize_state();
  g_initialized = 1u;
}

/* ==================== App-specific Controls ==================== */

__attribute__((export_name("set_mode")))
void set_mode(int32_t mode) {
  uint32_t m = (uint32_t)clamp_i32(mode, 0, 2);
  if (m != g_state.mode) {
    g_state.mode = m;
    apply_preset_internal(PRESET_SPECIAL);
    xapp_beep(320.0 + (double)m * 120.0, 36.0, 0, 0.03);
  }
}

__attribute__((export_name("set_element")))
void set_element(int32_t element) {
  g_state.element = (uint32_t)clamp_i32(element, 0, 4);
}

__attribute__((export_name("set_brush")))
void set_brush(int32_t brush) {
  g_state.brush = (uint32_t)clamp_i32(brush, 1, 8);
}

__attribute__((export_name("load_preset")))
void load_preset(int32_t preset) {
  int32_t p = clamp_i32(preset, 0, 2);
  apply_preset_internal(p);
  if (p == PRESET_CLEAR) {
    xapp_beep(220.0, 40.0, 3, 0.025);
  } else if (p == PRESET_SOUP) {
    xapp_beep(440.0, 35.0, 0, 0.03);
  } else {
    xapp_beep(587.0, 40.0, 0, 0.03);
  }
}

__attribute__((export_name("get_mode")))
int32_t get_mode(void) {
  return (int32_t)g_state.mode;
}

__attribute__((export_name("get_element")))
int32_t get_element(void) {
  return (int32_t)g_state.element;
}

__attribute__((export_name("get_brush")))
int32_t get_brush(void) {
  return (int32_t)g_state.brush;
}

__attribute__((export_name("get_generation")))
int32_t get_generation(void) {
  return (int32_t)g_state.generation;
}

__attribute__((export_name("get_live_count")))
int32_t get_live_count(void) {
  return (int32_t)g_state.live_count;
}
