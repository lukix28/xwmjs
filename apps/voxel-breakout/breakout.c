#include <stdint.h>

/* -------------------------------------------------------------------------
 * xapp_abi_v1 host imports (provided by xapp.js)
 * ------------------------------------------------------------------------- */
extern double xapp_rand(void);
extern double xapp_now(void);
extern double xapp_sin(double x);
extern double xapp_cos(double x);
extern double xapp_sqrt(double x);
extern void xapp_beep(double freq, double duration_ms, int32_t wave_type, double volume);

#define EXPORT(name) __attribute__((export_name(name)))

/* -------------------------------------------------------------------------
 * Constants
 * ------------------------------------------------------------------------- */
#define FB_W 320
#define FB_H 240

#define STATE_MAGIC   0x5842524Bu /* 'XBRK' */
#define STATE_VERSION 1u

#define BRICK_ROWS 6
#define BRICK_COLS 10
#define BRICK_COUNT (BRICK_ROWS * BRICK_COLS)

#define PLAY_LEFT   8
#define PLAY_RIGHT  311
#define PLAY_TOP    22
#define PLAY_BOTTOM 235

#define BRICK_W      28
#define BRICK_H      10
#define BRICK_GAP_X  2
#define BRICK_GAP_Y  2
#define BRICK_START_X 11
#define BRICK_START_Y 36

#define PADDLE_Y       219.0f
#define PADDLE_H       8
#define PADDLE_BASE_W  48.0f
#define PADDLE_WIDE_W  72.0f
#define PADDLE_SPEED   235.0f

#define MAX_BALLS      4
#define TRAIL_LEN      8
#define BALL_RADIUS    3.0f
#define BALL_BASE_SPD  158.0f
#define BALL_MAX_SPD   245.0f

#define MAX_POWERUPS   6
#define POWERUP_W      14.0f
#define POWERUP_H      8.0f
#define POWERUP_SPEED  68.0f

#define MAX_PARTICLES  160
#define MAX_POPUPS     10

#define BRICK_TYPE_NORMAL 0
#define BRICK_TYPE_ARMOR  1
#define BRICK_TYPE_BONUS  2

#define PWR_MULTIBALL 0
#define PWR_WIDE      1
#define PWR_BONUS     2

#define WAVE_SINE     0
#define WAVE_SQUARE   1
#define WAVE_SAWTOOTH 2
#define WAVE_TRIANGLE 3

#define KEY_LEFT  37
#define KEY_RIGHT 39
#define KEY_A     65
#define KEY_D     68
#define KEY_SPACE 32
#define KEY_R     82

#define PI_F 3.14159265f

/* -------------------------------------------------------------------------
 * Data Structures
 * ------------------------------------------------------------------------- */
typedef struct {
    int8_t  hp;
    int8_t  max_hp;
    uint8_t type;
    uint8_t row_color;
    float   flash_ms;
} Brick;

typedef struct {
    float x;
    float y;
    float vx;
    float vy;
    uint8_t active;
    uint8_t trail_idx;
    uint8_t trail_count;
    uint8_t pad;
    float trail_x[TRAIL_LEN];
    float trail_y[TRAIL_LEN];
} Ball;

typedef struct {
    float x;
    float y;
    float vy;
    uint8_t active;
    uint8_t kind;
    uint16_t pad;
} Powerup;

/* Contiguous serializable game state (~1.0 KB) */
typedef struct {
    uint32_t magic;
    uint32_t version;
    uint32_t struct_size;
    uint32_t rng_state;

    int32_t score;
    int32_t high_score;
    int32_t level;
    int32_t lives;
    int32_t game_over;
    int32_t launch_wait;
    int32_t bricks_remaining;
    int32_t combo;

    float paddle_x;
    float paddle_w;
    float paddle_target_x;
    float wide_timer_ms;
    float stage_clear_ms;
    float sim_time_s;

    Brick   bricks[BRICK_COUNT];
    Ball    balls[MAX_BALLS];
    Powerup powerups[MAX_POWERUPS];
} GameState;

/* Transient visual FX (excluded from saved binary snapshot) */
typedef struct {
    float x, y;
    float vx, vy;
    float life_ms;
    float max_life_ms;
    uint8_t r, g, b;
    uint8_t size;
} Particle;

typedef struct {
    float x, y;
    float life_ms;
    uint8_t r, g, b;
    char text[8];
} Popup;

typedef struct {
    uint8_t key_left;
    uint8_t key_right;
    uint8_t key_space_prev;
    uint8_t ptr_active;
    float   ptr_x;
    float   shake_ms;
    float   shake_mag;
    float   paddle_flash_ms;
    float   border_flash_ms;
    uint8_t border_flash_r;
    uint8_t border_flash_g;
    uint8_t border_flash_b;
    uint8_t initialized;
    Particle particles[MAX_PARTICLES];
    Popup    popups[MAX_POPUPS];
} TransientFX;

static GameState   g_state;
static TransientFX g_fx;
static uint32_t    g_fb[FB_W * FB_H]; /* packed ABGR in little-endian => RGBA bytes */

/* -------------------------------------------------------------------------
 * Tiny helpers (zero libc dependency)
 * ------------------------------------------------------------------------- */
static void zero_bytes(void *ptr, uint32_t len) {
    uint8_t *p = (uint8_t *)ptr;
    for (uint32_t i = 0; i < len; i++) {
        p[i] = 0;
    }
}

static void copy_bytes(void *dst, const void *src, uint32_t len) {
    uint8_t *d = (uint8_t *)dst;
    const uint8_t *s = (const uint8_t *)src;
    for (uint32_t i = 0; i < len; i++) {
        d[i] = s[i];
    }
}

static float clampf(float v, float lo, float hi) {
    return v < lo ? lo : (v > hi ? hi : v);
}

static int32_t clampi(int32_t v, int32_t lo, int32_t hi) {
    return v < lo ? lo : (v > hi ? hi : v);
}

static float absf(float v) {
    return v < 0.0f ? -v : v;
}

static uint32_t rng_next_u32(void) {
    uint32_t x = g_state.rng_state;
    if (x == 0u) x = 0x9E3779B9u;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    g_state.rng_state = x;
    return x;
}

static float rng_next_f(void) {
    return (float)(rng_next_u32() & 0x00FFFFFFu) / (float)0x01000000u;
}

static uint32_t pack_rgba(uint8_t r, uint8_t g, uint8_t b) {
    /* Little-endian memory bytes: [R, G, B, 255] */
    return 0xFF000000u | ((uint32_t)b << 16) | ((uint32_t)g << 8) | (uint32_t)r;
}

static uint8_t clamp_u8(int32_t v) {
    return (uint8_t)(v < 0 ? 0 : (v > 255 ? 255 : v));
}

static void put_px(int32_t x, int32_t y, uint8_t r, uint8_t g, uint8_t b) {
    if (x < 0 || x >= FB_W || y < 0 || y >= FB_H) return;
    g_fb[y * FB_W + x] = pack_rgba(r, g, b);
}

static void blend_px(int32_t x, int32_t y, uint8_t r, uint8_t g, uint8_t b, uint8_t alpha) {
    if (x < 0 || x >= FB_W || y < 0 || y >= FB_H || alpha == 0) return;
    uint32_t dst = g_fb[y * FB_W + x];
    uint32_t dr = dst & 0xFFu;
    uint32_t dg = (dst >> 8) & 0xFFu;
    uint32_t db = (dst >> 16) & 0xFFu;
    uint32_t inv = 255u - (uint32_t)alpha;
    uint32_t nr = (dr * inv + (uint32_t)r * alpha) / 255u;
    uint32_t ng = (dg * inv + (uint32_t)g * alpha) / 255u;
    uint32_t nb = (db * inv + (uint32_t)b * alpha) / 255u;
    g_fb[y * FB_W + x] = pack_rgba((uint8_t)nr, (uint8_t)ng, (uint8_t)nb);
}

static void add_px(int32_t x, int32_t y, uint8_t r, uint8_t g, uint8_t b, uint8_t alpha) {
    if (x < 0 || x >= FB_W || y < 0 || y >= FB_H || alpha == 0) return;
    uint32_t dst = g_fb[y * FB_W + x];
    int32_t nr = (int32_t)(dst & 0xFFu) + ((int32_t)r * alpha) / 255;
    int32_t ng = (int32_t)((dst >> 8) & 0xFFu) + ((int32_t)g * alpha) / 255;
    int32_t nb = (int32_t)((dst >> 16) & 0xFFu) + ((int32_t)b * alpha) / 255;
    g_fb[y * FB_W + x] = pack_rgba(clamp_u8(nr), clamp_u8(ng), clamp_u8(nb));
}

static void fill_rect(int32_t x, int32_t y, int32_t w, int32_t h, uint8_t r, uint8_t g, uint8_t b) {
    int32_t x0 = clampi(x, 0, FB_W);
    int32_t y0 = clampi(y, 0, FB_H);
    int32_t x1 = clampi(x + w, 0, FB_W);
    int32_t y1 = clampi(y + h, 0, FB_H);
    uint32_t col = pack_rgba(r, g, b);
    for (int32_t py = y0; py < y1; py++) {
        uint32_t *row = &g_fb[py * FB_W];
        for (int32_t px = x0; px < x1; px++) {
            row[px] = col;
        }
    }
}

static void blend_rect(int32_t x, int32_t y, int32_t w, int32_t h, uint8_t r, uint8_t g, uint8_t b, uint8_t alpha) {
    int32_t x0 = clampi(x, 0, FB_W);
    int32_t y0 = clampi(y, 0, FB_H);
    int32_t x1 = clampi(x + w, 0, FB_W);
    int32_t y1 = clampi(y + h, 0, FB_H);
    for (int32_t py = y0; py < y1; py++) {
        for (int32_t px = x0; px < x1; px++) {
            blend_px(px, py, r, g, b, alpha);
        }
    }
}

static void add_rect(int32_t x, int32_t y, int32_t w, int32_t h, uint8_t r, uint8_t g, uint8_t b, uint8_t alpha) {
    int32_t x0 = clampi(x, 0, FB_W);
    int32_t y0 = clampi(y, 0, FB_H);
    int32_t x1 = clampi(x + w, 0, FB_W);
    int32_t y1 = clampi(y + h, 0, FB_H);
    for (int32_t py = y0; py < y1; py++) {
        for (int32_t px = x0; px < x1; px++) {
            add_px(px, py, r, g, b, alpha);
        }
    }
}

static void draw_circle_fill(int32_t cx, int32_t cy, int32_t rad, uint8_t r, uint8_t g, uint8_t b, uint8_t alpha) {
    int32_t r2 = rad * rad;
    for (int32_t dy = -rad; dy <= rad; dy++) {
        for (int32_t dx = -rad; dx <= rad; dx++) {
            if (dx * dx + dy * dy <= r2) {
                if (alpha == 255) {
                    put_px(cx + dx, cy + dy, r, g, b);
                } else {
                    add_px(cx + dx, cy + dy, r, g, b, alpha);
                }
            }
        }
    }
}

static void int_to_str(int32_t val, char *out, int32_t min_digits) {
    char rev[16];
    int32_t n = 0;
    uint32_t u = val < 0 ? (uint32_t)(-val) : (uint32_t)val;
    int32_t pos = 0;
    if (val < 0) out[pos++] = '-';
    if (u == 0) {
        rev[n++] = '0';
    } else {
        while (u > 0 && n < 15) {
            rev[n++] = (char)('0' + (u % 10u));
            u /= 10u;
        }
    }
    while (n < min_digits && n < 15) {
        rev[n++] = '0';
    }
    while (n > 0) {
        out[pos++] = rev[--n];
    }
    out[pos] = '\0';
}

/* -------------------------------------------------------------------------
 * Built-in crisp 3x5 bitmap font
 * Each glyph is 5 rows of 3 bits (MSB = left pixel).
 * ------------------------------------------------------------------------- */
static uint16_t glyph_3x5(char c) {
    if (c >= 'a' && c <= 'z') c = (char)(c - 'a' + 'A');
    switch (c) {
        case '0': return 0b111101101101111;
        case '1': return 0b010110010010111;
        case '2': return 0b111001111100111;
        case '3': return 0b111001111001111;
        case '4': return 0b101101111001001;
        case '5': return 0b111100111001111;
        case '6': return 0b111100111101111;
        case '7': return 0b111001001010010;
        case '8': return 0b111101111101111;
        case '9': return 0b111101111001111;
        case 'A': return 0b010101111101101;
        case 'B': return 0b110101110101110;
        case 'C': return 0b111100100100111;
        case 'D': return 0b110101101101110;
        case 'E': return 0b111100110100111;
        case 'F': return 0b111100110100100;
        case 'G': return 0b111100101101111;
        case 'H': return 0b101101111101101;
        case 'I': return 0b111010010010111;
        case 'J': return 0b001001001101111;
        case 'K': return 0b101101110101101;
        case 'L': return 0b100100100100111;
        case 'M': return 0b101111111101101;
        case 'N': return 0b110101101101101;
        case 'O': return 0b111101101101111;
        case 'P': return 0b111101111100100;
        case 'Q': return 0b111101101111001;
        case 'R': return 0b110101110101101;
        case 'S': return 0b111100111001111;
        case 'T': return 0b111010010010010;
        case 'U': return 0b101101101101111;
        case 'V': return 0b101101101101010;
        case 'W': return 0b101101111111101;
        case 'X': return 0b101101010101101;
        case 'Y': return 0b101101010010010;
        case 'Z': return 0b111001010100111;
        case ':': return 0b000010000010000;
        case '-': return 0b000000111000000;
        case '+': return 0b000010111010000;
        case '!': return 0b010010010000010;
        case '/': return 0b001001010100100;
        case '.': return 0b000000000000010;
        default:  return 0;
    }
}

static int32_t text_width_3x5(const char *s, int32_t scale) {
    int32_t len = 0;
    while (s[len] != '\0') len++;
    if (len == 0) return 0;
    return len * (4 * scale) - scale;
}

static void draw_text_3x5(int32_t x, int32_t y, const char *s, int32_t scale, uint8_t r, uint8_t g, uint8_t b) {
    int32_t cx = x;
    for (int32_t i = 0; s[i] != '\0'; i++) {
        uint16_t bits = glyph_3x5(s[i]);
        if (bits != 0) {
            for (int32_t gy = 0; gy < 5; gy++) {
                int32_t shift = (4 - gy) * 3;
                for (int32_t gx = 0; gx < 3; gx++) {
                    if ((bits >> (shift + (2 - gx))) & 1u) {
                        fill_rect(cx + gx * scale, y + gy * scale, scale, scale, r, g, b);
                    }
                }
            }
        }
        cx += 4 * scale;
    }
}

static void draw_text_shadow(int32_t x, int32_t y, const char *s, int32_t scale, uint8_t r, uint8_t g, uint8_t b) {
    draw_text_3x5(x + scale, y + scale, s, scale, 8, 10, 22);
    draw_text_3x5(x, y, s, scale, r, g, b);
}

/* -------------------------------------------------------------------------
 * Palettes
 * ------------------------------------------------------------------------- */
static void get_brick_color(uint8_t row_color, uint8_t type, uint8_t *r, uint8_t *g, uint8_t *b) {
    if (type == BRICK_TYPE_BONUS) {
        *r = 255; *g = 205; *b = 48;
        return;
    }
    if (type == BRICK_TYPE_ARMOR) {
        switch (row_color % 3) {
            case 0: *r = 165; *g = 210; *b = 255; return;
            case 1: *r = 225; *g = 120; *b = 255; return;
            default: *r = 255; *g = 148; *b = 92; return;
        }
    }
    switch (row_color % 6) {
        case 0: *r = 255; *g = 62;  *b = 140; return; /* neon magenta-pink */
        case 1: *r = 255; *g = 122; *b = 58;  return; /* cyber orange */
        case 2: *r = 248; *g = 216; *b = 54;  return; /* arcade yellow */
        case 3: *r = 56;  *g = 242; *b = 142; return; /* matrix emerald */
        case 4: *r = 46;  *g = 218; *b = 255; return; /* laser cyan */
        default: *r = 152; *g = 104; *b = 255; return; /* electric violet */
    }
}

/* -------------------------------------------------------------------------
 * FX Helpers
 * ------------------------------------------------------------------------- */
static void spawn_particle(float x, float y, float vx, float vy, float life_ms, uint8_t r, uint8_t g, uint8_t b, uint8_t size) {
    for (int32_t i = 0; i < MAX_PARTICLES; i++) {
        if (g_fx.particles[i].life_ms <= 0.0f) {
            g_fx.particles[i].x = x;
            g_fx.particles[i].y = y;
            g_fx.particles[i].vx = vx;
            g_fx.particles[i].vy = vy;
            g_fx.particles[i].life_ms = life_ms;
            g_fx.particles[i].max_life_ms = life_ms;
            g_fx.particles[i].r = r;
            g_fx.particles[i].g = g;
            g_fx.particles[i].b = b;
            g_fx.particles[i].size = size;
            return;
        }
    }
}

static void spawn_burst(float cx, float cy, uint8_t r, uint8_t g, uint8_t b, int32_t count, float speed) {
    for (int32_t i = 0; i < count; i++) {
        float ang = rng_next_f() * 2.0f * PI_F;
        float spd = speed * (0.35f + rng_next_f() * 0.95f);
        float vx = (float)xapp_cos(ang) * spd;
        float vy = (float)xapp_sin(ang) * spd - 20.0f;
        float life = 220.0f + rng_next_f() * 340.0f;
        uint8_t sz = (rng_next_f() > 0.65f) ? 2 : 1;
        uint8_t pr = clamp_u8((int32_t)r + (rng_next_f() > 0.7f ? 60 : 0));
        uint8_t pg = clamp_u8((int32_t)g + (rng_next_f() > 0.7f ? 60 : 0));
        uint8_t pb = clamp_u8((int32_t)b + (rng_next_f() > 0.7f ? 60 : 0));
        spawn_particle(cx, cy, vx, vy, life, pr, pg, pb, sz);
    }
}

static void spawn_popup(float x, float y, const char *txt, uint8_t r, uint8_t g, uint8_t b) {
    int32_t slot = 0;
    float lowest = 1e9f;
    for (int32_t i = 0; i < MAX_POPUPS; i++) {
        if (g_fx.popups[i].life_ms <= 0.0f) {
            slot = i;
            break;
        }
        if (g_fx.popups[i].life_ms < lowest) {
            lowest = g_fx.popups[i].life_ms;
            slot = i;
        }
    }
    g_fx.popups[slot].x = x;
    g_fx.popups[slot].y = y;
    g_fx.popups[slot].life_ms = 680.0f;
    g_fx.popups[slot].r = r;
    g_fx.popups[slot].g = g;
    g_fx.popups[slot].b = b;
    int32_t k = 0;
    while (txt[k] != '\0' && k < 7) {
        g_fx.popups[slot].text[k] = txt[k];
        k++;
    }
    g_fx.popups[slot].text[k] = '\0';
}

static void trigger_shake(float mag, float ms) {
    if (mag > g_fx.shake_mag || g_fx.shake_ms <= 0.0f) {
        g_fx.shake_mag = mag;
    }
    if (ms > g_fx.shake_ms) {
        g_fx.shake_ms = ms;
    }
}

static void trigger_border_flash(uint8_t r, uint8_t g, uint8_t b, float ms) {
    g_fx.border_flash_r = r;
    g_fx.border_flash_g = g;
    g_fx.border_flash_b = b;
    g_fx.border_flash_ms = ms;
}

static void add_score(int32_t pts) {
    g_state.score += pts;
    if (g_state.score > g_state.high_score) {
        g_state.high_score = g_state.score;
    }
}

/* -------------------------------------------------------------------------
 * Audio helpers
 * ------------------------------------------------------------------------- */
static void sfx_paddle_bounce(void) {
    xapp_beep(210.0, 42.0, WAVE_TRIANGLE, 0.14);
}

static void sfx_wall_bounce(void) {
    xapp_beep(340.0, 22.0, WAVE_SINE, 0.06);
}

static void sfx_brick_hit(int32_t row, int32_t destroyed, int32_t is_bonus) {
    double base = 360.0 + (double)(BRICK_ROWS - 1 - row) * 62.0;
    if (is_bonus) {
        xapp_beep(880.0, 55.0, WAVE_TRIANGLE, 0.16);
        xapp_beep(1174.6, 80.0, WAVE_SINE, 0.14);
    } else if (destroyed) {
        xapp_beep(base + (double)g_state.combo * 18.0, 55.0, WAVE_SQUARE, 0.10);
    } else {
        xapp_beep(base * 0.72, 36.0, WAVE_TRIANGLE, 0.11);
    }
}

static void sfx_powerup(uint8_t kind) {
    if (kind == PWR_MULTIBALL) {
        xapp_beep(523.25, 60.0, WAVE_TRIANGLE, 0.14);
        xapp_beep(783.99, 85.0, WAVE_SINE, 0.14);
    } else if (kind == PWR_WIDE) {
        xapp_beep(440.0, 60.0, WAVE_SINE, 0.14);
        xapp_beep(659.25, 80.0, WAVE_TRIANGLE, 0.14);
    } else {
        xapp_beep(698.46, 55.0, WAVE_TRIANGLE, 0.15);
        xapp_beep(1046.5, 95.0, WAVE_SINE, 0.15);
    }
}

static void sfx_life_lost(void) {
    xapp_beep(220.0, 120.0, WAVE_SAWTOOTH, 0.14);
    xapp_beep(130.0, 180.0, WAVE_SAWTOOTH, 0.12);
}

static void sfx_level_clear(void) {
    xapp_beep(523.25, 75.0, WAVE_TRIANGLE, 0.15);
    xapp_beep(659.25, 75.0, WAVE_TRIANGLE, 0.15);
    xapp_beep(783.99, 140.0, WAVE_SINE, 0.16);
}

static void sfx_launch(void) {
    xapp_beep(420.0, 48.0, WAVE_TRIANGLE, 0.11);
}

/* -------------------------------------------------------------------------
 * Level & Ball Setup
 * ------------------------------------------------------------------------- */
static void clear_balls_and_powerups(void) {
    for (int32_t i = 0; i < MAX_BALLS; i++) {
        g_state.balls[i].active = 0;
        g_state.balls[i].trail_idx = 0;
        g_state.balls[i].trail_count = 0;
    }
    for (int32_t i = 0; i < MAX_POWERUPS; i++) {
        g_state.powerups[i].active = 0;
    }
}

static void reset_ball_on_paddle(void) {
    clear_balls_and_powerups();
    g_state.launch_wait = 1;
    g_state.balls[0].active = 1;
    g_state.balls[0].x = g_state.paddle_x + g_state.paddle_w * 0.5f;
    g_state.balls[0].y = PADDLE_Y - BALL_RADIUS - 1.5f;
    g_state.balls[0].vx = 0.0f;
    g_state.balls[0].vy = 0.0f;
    g_state.balls[0].trail_idx = 0;
    g_state.balls[0].trail_count = 0;
}

static void build_level(int32_t level) {
    int32_t pattern = (level - 1) % 6;
    int32_t remaining = 0;

    for (int32_t row = 0; row < BRICK_ROWS; row++) {
        for (int32_t col = 0; col < BRICK_COLS; col++) {
            int32_t idx = row * BRICK_COLS + col;
            Brick *bk = &g_state.bricks[idx];
            bk->hp = 0;
            bk->max_hp = 0;
            bk->type = BRICK_TYPE_NORMAL;
            bk->row_color = (uint8_t)row;
            bk->flash_ms = 0.0f;

            int32_t present = 1;
            int32_t hp = 1;
            uint8_t type = BRICK_TYPE_NORMAL;

            int32_t sym_col = col < 5 ? col : (9 - col);

            if (pattern == 0) {
                /* Classic Cyber Spectrum */
                present = 1;
                if (row == 0) { hp = 2; type = BRICK_TYPE_ARMOR; }
                else if (row == 2 && (col == 2 || col == 7)) { hp = 1; type = BRICK_TYPE_BONUS; }
            } else if (pattern == 1) {
                /* Fortress Arch */
                if (row == 5 && sym_col >= 2 && sym_col <= 4) present = 0;
                else if (row == 4 && sym_col == 4) present = 0;
                if (row <= 1 && (col % 2 == 0)) { hp = 2; type = BRICK_TYPE_ARMOR; }
                if (row == 3 && sym_col == 4) { hp = 1; type = BRICK_TYPE_BONUS; }
            } else if (pattern == 2) {
                /* Neon Diamond */
                int32_t dist = absf((float)row - 2.5f) > 1.8f ? 1 : 0;
                if (dist && sym_col == 0) present = 0;
                if (row == 0 && sym_col == 1) present = 0;
                if (row == 5 && sym_col == 1) present = 0;
                if (row == 2 && sym_col == 4) { hp = 1; type = BRICK_TYPE_BONUS; }
                else if (row == 3 && sym_col == 4) { hp = 1; type = BRICK_TYPE_BONUS; }
                else if (row == 1 || row == 4) { hp = 2; type = BRICK_TYPE_ARMOR; }
            } else if (pattern == 3) {
                /* Checker Armor */
                if (((row + col) & 1) == 0 && row < 4) {
                    hp = 2;
                    type = BRICK_TYPE_ARMOR;
                }
                if (row == 2 && (col == 1 || col == 8)) {
                    hp = 1;
                    type = BRICK_TYPE_BONUS;
                }
            } else if (pattern == 4) {
                /* Twin Towers */
                if (sym_col == 4 && row >= 2) present = 0;
                if (row == 0) { hp = 2; type = BRICK_TYPE_ARMOR; }
                if (row == 1 && sym_col == 4) { hp = 1; type = BRICK_TYPE_BONUS; }
                if (sym_col == 0 && (row == 1 || row == 3)) { hp = 2; type = BRICK_TYPE_ARMOR; }
            } else {
                /* Neon Cascade */
                if (row >= 3 && sym_col < (row - 2)) present = 0;
                if (row == 0 || row == 2) { hp = 2; type = BRICK_TYPE_ARMOR; }
                if ((row + col) % 7 == 0) { hp = 1; type = BRICK_TYPE_BONUS; }
            }

            if (present) {
                if (level >= 3 && type == BRICK_TYPE_ARMOR && row == 0) {
                    hp = 3;
                }
                if (level >= 2 && type == BRICK_TYPE_NORMAL && row == 0 && (col % 3 == 0)) {
                    type = BRICK_TYPE_ARMOR;
                    hp = 2;
                }
                if (type == BRICK_TYPE_NORMAL && ((row * 13 + col * 7 + level * 5) % 19 == 0)) {
                    type = BRICK_TYPE_BONUS;
                    hp = 1;
                }
                bk->hp = (int8_t)hp;
                bk->max_hp = (int8_t)hp;
                bk->type = type;
                remaining++;
            }
        }
    }

    g_state.bricks_remaining = remaining;
    g_state.stage_clear_ms = 0.0f;
    g_state.combo = 0;
    g_state.wide_timer_ms = 0.0f;
    g_state.paddle_w = PADDLE_BASE_W;
    g_state.paddle_x = (float)(PLAY_LEFT + PLAY_RIGHT) * 0.5f - g_state.paddle_w * 0.5f;
    g_state.paddle_target_x = g_state.paddle_x;
    reset_ball_on_paddle();
}

static void reset_game(int32_t keep_high_score) {
    int32_t hi = keep_high_score ? g_state.high_score : 0;
    zero_bytes(&g_state, (uint32_t)sizeof(GameState));
    zero_bytes(&g_fx, (uint32_t)sizeof(TransientFX));
    g_fx.initialized = 1;

    uint32_t seed = (uint32_t)(xapp_rand() * 4294967295.0);
    if (seed == 0u) seed = 0x51A7C0DEu;
    g_state.magic = STATE_MAGIC;
    g_state.version = STATE_VERSION;
    g_state.struct_size = (uint32_t)sizeof(GameState);
    g_state.rng_state = seed;
    g_state.score = 0;
    g_state.high_score = hi;
    g_state.level = 1;
    g_state.lives = 3;
    g_state.game_over = 0;
    g_state.launch_wait = 1;
    build_level(1);
}

static float current_ball_speed(void) {
    float s = BALL_BASE_SPD + (float)(g_state.level - 1) * 14.0f;
    return clampf(s, BALL_BASE_SPD, BALL_MAX_SPD);
}

static void launch_now(void) {
    if (g_state.game_over) {
        reset_game(1);
    }
    if (!g_state.launch_wait) return;

    g_state.launch_wait = 0;
    Ball *b = &g_state.balls[0];
    b->active = 1;
    b->x = g_state.paddle_x + g_state.paddle_w * 0.5f;
    b->y = PADDLE_Y - BALL_RADIUS - 1.5f;
    float spd = current_ball_speed();
    float ang = -PI_F * 0.5f + (rng_next_f() - 0.5f) * 0.52f;
    b->vx = (float)xapp_cos(ang) * spd;
    b->vy = (float)xapp_sin(ang) * spd;
    if (b->vy > -spd * 0.55f) b->vy = -spd * 0.55f;
    b->trail_idx = 0;
    b->trail_count = 0;
    sfx_launch();
}

static void spawn_powerup(float cx, float cy, uint8_t kind) {
    for (int32_t i = 0; i < MAX_POWERUPS; i++) {
        if (!g_state.powerups[i].active) {
            g_state.powerups[i].active = 1;
            g_state.powerups[i].kind = kind;
            g_state.powerups[i].x = cx;
            g_state.powerups[i].y = cy;
            g_state.powerups[i].vy = POWERUP_SPEED + rng_next_f() * 14.0f;
            return;
        }
    }
}

static void apply_powerup(uint8_t kind, float px, float py) {
    sfx_powerup(kind);
    if (kind == PWR_MULTIBALL) {
        /* Find an active ball to split */
        int32_t src_idx = -1;
        for (int32_t i = 0; i < MAX_BALLS; i++) {
            if (g_state.balls[i].active) {
                src_idx = i;
                break;
            }
        }
        int32_t spawned = 0;
        if (src_idx >= 0) {
            Ball *src = &g_state.balls[src_idx];
            float spd = (float)xapp_sqrt(src->vx * src->vx + src->vy * src->vy);
            if (spd < BALL_BASE_SPD) spd = current_ball_speed();
            for (int32_t i = 0; i < MAX_BALLS && spawned < 2; i++) {
                if (!g_state.balls[i].active) {
                    float dir = (spawned == 0) ? -1.0f : 1.0f;
                    float ang = -PI_F * 0.5f + dir * (0.38f + rng_next_f() * 0.28f);
                    g_state.balls[i].active = 1;
                    g_state.balls[i].x = src->x;
                    g_state.balls[i].y = src->y;
                    g_state.balls[i].vx = (float)xapp_cos(ang) * spd;
                    g_state.balls[i].vy = (float)xapp_sin(ang) * spd;
                    g_state.balls[i].trail_idx = 0;
                    g_state.balls[i].trail_count = 0;
                    spawned++;
                }
            }
        }
        add_score(100);
        spawn_popup(px, py - 6.0f, spawned > 0 ? "MULTI!" : "+100", 60, 238, 255);
        spawn_burst(px, py, 60, 238, 255, 14, 95.0f);
        trigger_border_flash(46, 218, 255, 180.0f);
    } else if (kind == PWR_WIDE) {
        float center = g_state.paddle_x + g_state.paddle_w * 0.5f;
        g_state.paddle_w = PADDLE_WIDE_W;
        g_state.paddle_x = clampf(center - g_state.paddle_w * 0.5f, (float)PLAY_LEFT + 2.0f, (float)PLAY_RIGHT - 1.0f - g_state.paddle_w);
        g_state.wide_timer_ms = 12000.0f;
        add_score(75);
        spawn_popup(px, py - 6.0f, "WIDE!", 64, 255, 148);
        spawn_burst(px, py, 64, 255, 148, 12, 85.0f);
        trigger_border_flash(56, 242, 142, 160.0f);
    } else {
        int32_t pts = 250 * g_state.level;
        char buf[8];
        buf[0] = '+';
        int_to_str(pts, buf + 1, 1);
        add_score(pts);
        spawn_popup(px, py - 6.0f, buf, 255, 214, 62);
        spawn_burst(px, py, 255, 214, 62, 16, 110.0f);
        trigger_border_flash(255, 205, 48, 190.0f);
    }
}

static void record_ball_trail(Ball *b) {
    b->trail_x[b->trail_idx] = b->x;
    b->trail_y[b->trail_idx] = b->y;
    b->trail_idx = (uint8_t)((b->trail_idx + 1) % TRAIL_LEN);
    if (b->trail_count < TRAIL_LEN) {
        b->trail_count++;
    }
}

static void enforce_ball_angle(Ball *b) {
    float spd = (float)xapp_sqrt(b->vx * b->vx + b->vy * b->vy);
    if (spd < 1.0f) return;
    float min_vy = spd * 0.24f;
    if (absf(b->vy) < min_vy) {
        float sign_y = b->vy < 0.0f ? -1.0f : 1.0f;
        float sign_x = b->vx < 0.0f ? -1.0f : 1.0f;
        b->vy = sign_y * min_vy;
        b->vx = sign_x * (float)xapp_sqrt(spd * spd - min_vy * min_vy);
    }
}

/* -------------------------------------------------------------------------
 * Simulation Step
 * ------------------------------------------------------------------------- */
static void step_fx(float dt_ms) {
    float dt_s = dt_ms * 0.001f;
    if (g_fx.shake_ms > 0.0f) {
        g_fx.shake_ms -= dt_ms;
        if (g_fx.shake_ms < 0.0f) g_fx.shake_ms = 0.0f;
    }
    if (g_fx.paddle_flash_ms > 0.0f) {
        g_fx.paddle_flash_ms -= dt_ms;
        if (g_fx.paddle_flash_ms < 0.0f) g_fx.paddle_flash_ms = 0.0f;
    }
    if (g_fx.border_flash_ms > 0.0f) {
        g_fx.border_flash_ms -= dt_ms;
        if (g_fx.border_flash_ms < 0.0f) g_fx.border_flash_ms = 0.0f;
    }

    for (int32_t i = 0; i < BRICK_COUNT; i++) {
        if (g_state.bricks[i].flash_ms > 0.0f) {
            g_state.bricks[i].flash_ms -= dt_ms;
            if (g_state.bricks[i].flash_ms < 0.0f) g_state.bricks[i].flash_ms = 0.0f;
        }
    }

    for (int32_t i = 0; i < MAX_PARTICLES; i++) {
        Particle *p = &g_fx.particles[i];
        if (p->life_ms <= 0.0f) continue;
        p->life_ms -= dt_ms;
        p->x += p->vx * dt_s;
        p->y += p->vy * dt_s;
        p->vy += 170.0f * dt_s;
        p->vx *= 0.985f;
    }

    for (int32_t i = 0; i < MAX_POPUPS; i++) {
        Popup *pop = &g_fx.popups[i];
        if (pop->life_ms <= 0.0f) continue;
        pop->life_ms -= dt_ms;
        pop->y -= 24.0f * dt_s;
    }
}

static void step_paddle(float dt_ms) {
    float dt_s = dt_ms * 0.001f;
    float min_x = (float)PLAY_LEFT + 2.0f;
    float max_x = (float)PLAY_RIGHT - 1.0f - g_state.paddle_w;

    if (g_state.wide_timer_ms > 0.0f) {
        g_state.wide_timer_ms -= dt_ms;
        if (g_state.wide_timer_ms <= 0.0f) {
            g_state.wide_timer_ms = 0.0f;
            float center = g_state.paddle_x + g_state.paddle_w * 0.5f;
            g_state.paddle_w = PADDLE_BASE_W;
            max_x = (float)PLAY_RIGHT - 1.0f - g_state.paddle_w;
            g_state.paddle_x = clampf(center - g_state.paddle_w * 0.5f, min_x, max_x);
        }
    }

    int32_t move_dir = (int32_t)g_fx.key_right - (int32_t)g_fx.key_left;
    if (move_dir != 0) {
        g_fx.ptr_active = 0;
        g_state.paddle_x += (float)move_dir * PADDLE_SPEED * dt_s;
        g_state.paddle_x = clampf(g_state.paddle_x, min_x, max_x);
        g_state.paddle_target_x = g_state.paddle_x;
    } else if (g_fx.ptr_active) {
        float target = clampf(g_fx.ptr_x - g_state.paddle_w * 0.5f, min_x, max_x);
        float diff = target - g_state.paddle_x;
        float lerp = clampf(dt_s * 24.0f, 0.0f, 1.0f);
        g_state.paddle_x += diff * lerp;
        g_state.paddle_x = clampf(g_state.paddle_x, min_x, max_x);
        g_state.paddle_target_x = target;
    }
}

static void step_ball_collisions(Ball *b, float sub_dt_s) {
    float prev_x = b->x;
    float prev_y = b->y;
    b->x += b->vx * sub_dt_s;
    b->y += b->vy * sub_dt_s;

    /* Wall collisions */
    float left_lim = (float)PLAY_LEFT + 1.0f + BALL_RADIUS;
    float right_lim = (float)PLAY_RIGHT - 1.0f - BALL_RADIUS;
    float top_lim = (float)PLAY_TOP + 1.0f + BALL_RADIUS;

    if (b->x < left_lim) {
        b->x = left_lim;
        b->vx = absf(b->vx);
        sfx_wall_bounce();
    } else if (b->x > right_lim) {
        b->x = right_lim;
        b->vx = -absf(b->vx);
        sfx_wall_bounce();
    }

    if (b->y < top_lim) {
        b->y = top_lim;
        b->vy = absf(b->vy);
        sfx_wall_bounce();
    }

    /* Paddle collision */
    if (b->vy > 0.0f) {
        float pad_top = PADDLE_Y - BALL_RADIUS;
        float pad_bot = PADDLE_Y + (float)PADDLE_H;
        if (b->y >= pad_top && prev_y <= pad_bot &&
            b->x + BALL_RADIUS >= g_state.paddle_x - 1.0f &&
            b->x - BALL_RADIUS <= g_state.paddle_x + g_state.paddle_w + 1.0f) {
            b->y = pad_top;
            float hit_norm = ((b->x - g_state.paddle_x) / g_state.paddle_w) * 2.0f - 1.0f;
            hit_norm = clampf(hit_norm, -1.0f, 1.0f);
            float spd = (float)xapp_sqrt(b->vx * b->vx + b->vy * b->vy);
            if (spd < current_ball_speed()) spd = current_ball_speed();
            spd = clampf(spd + 2.0f, BALL_BASE_SPD, BALL_MAX_SPD);

            float angle = -PI_F * 0.5f + hit_norm * 1.12f; /* +/- ~64 deg */
            b->vx = (float)xapp_cos(angle) * spd;
            b->vy = (float)xapp_sin(angle) * spd;
            enforce_ball_angle(b);

            g_state.combo = 0;
            g_fx.paddle_flash_ms = 120.0f;
            spawn_burst(b->x, PADDLE_Y, 80, 232, 255, 6, 55.0f);
            sfx_paddle_bounce();
        }
    }

    /* Brick collisions */
    for (int32_t row = 0; row < BRICK_ROWS; row++) {
        for (int32_t col = 0; col < BRICK_COLS; col++) {
            int32_t idx = row * BRICK_COLS + col;
            Brick *bk = &g_state.bricks[idx];
            if (bk->hp <= 0) continue;

            float bx0 = (float)(BRICK_START_X + col * (BRICK_W + BRICK_GAP_X));
            float by0 = (float)(BRICK_START_Y + row * (BRICK_H + BRICK_GAP_Y));
            float bx1 = bx0 + (float)BRICK_W;
            float by1 = by0 + (float)BRICK_H;

            if (b->x + BALL_RADIUS < bx0 || b->x - BALL_RADIUS > bx1 ||
                b->y + BALL_RADIUS < by0 || b->y - BALL_RADIUS > by1) {
                continue;
            }

            /* Resolve axis by previous position overlap */
            float overlap_left   = (b->x + BALL_RADIUS) - bx0;
            float overlap_right  = bx1 - (b->x - BALL_RADIUS);
            float overlap_top    = (b->y + BALL_RADIUS) - by0;
            float overlap_bottom = by1 - (b->y - BALL_RADIUS);
            float min_ox = overlap_left < overlap_right ? overlap_left : overlap_right;
            float min_oy = overlap_top < overlap_bottom ? overlap_top : overlap_bottom;

            if (prev_y + BALL_RADIUS <= by0 + 1.5f) {
                b->y = by0 - BALL_RADIUS;
                b->vy = -absf(b->vy);
            } else if (prev_y - BALL_RADIUS >= by1 - 1.5f) {
                b->y = by1 + BALL_RADIUS;
                b->vy = absf(b->vy);
            } else if (prev_x + BALL_RADIUS <= bx0 + 1.5f) {
                b->x = bx0 - BALL_RADIUS;
                b->vx = -absf(b->vx);
            } else if (prev_x - BALL_RADIUS >= bx1 - 1.5f) {
                b->x = bx1 + BALL_RADIUS;
                b->vx = absf(b->vx);
            } else if (min_ox < min_oy) {
                b->vx = -b->vx;
            } else {
                b->vy = -b->vy;
            }
            enforce_ball_angle(b);

            /* Damage brick */
            uint8_t cr, cg, cb;
            get_brick_color(bk->row_color, bk->type, &cr, &cg, &cb);
            bk->hp--;
            bk->flash_ms = 120.0f;

            float cx = bx0 + (float)BRICK_W * 0.5f;
            float cy = by0 + (float)BRICK_H * 0.5f;

            if (bk->hp <= 0) {
                g_state.bricks_remaining--;
                g_state.combo++;
                int32_t base_pts = (bk->type == BRICK_TYPE_BONUS) ? 300 :
                                   (bk->type == BRICK_TYPE_ARMOR) ? 150 : 100;
                int32_t row_bonus = (BRICK_ROWS - 1 - row) * 10;
                int32_t pts = (base_pts + row_bonus) * (1 + (g_state.combo > 6 ? 2 : (g_state.combo > 3 ? 1 : 0)));
                add_score(pts);

                char pbuf[8];
                pbuf[0] = '+';
                int_to_str(pts, pbuf + 1, 1);
                spawn_popup(cx, cy - 2.0f, pbuf, cr, cg, cb);

                spawn_burst(cx, cy, cr, cg, cb, bk->type == BRICK_TYPE_BONUS ? 22 : 14, 118.0f);
                if (bk->type == BRICK_TYPE_ARMOR || bk->type == BRICK_TYPE_BONUS) {
                    trigger_shake(1.8f, 110.0f);
                } else {
                    trigger_shake(0.9f, 60.0f);
                }

                /* Powerup drop chance */
                float chance = (bk->type == BRICK_TYPE_BONUS) ? 0.72f : 0.16f;
                if (rng_next_f() < chance) {
                    float roll = rng_next_f();
                    uint8_t kind = roll < 0.38f ? PWR_MULTIBALL : (roll < 0.72f ? PWR_WIDE : PWR_BONUS);
                    spawn_powerup(cx, cy, kind);
                }

                sfx_brick_hit(row, 1, bk->type == BRICK_TYPE_BONUS);
            } else {
                add_score(25);
                spawn_burst(cx, cy, cr, cg, cb, 6, 70.0f);
                trigger_shake(0.8f, 45.0f);
                sfx_brick_hit(row, 0, 0);
            }

            /* One brick hit per substep keeps bounce physics crisp */
            return;
        }
    }
}

/* -------------------------------------------------------------------------
 * Rendering
 * ------------------------------------------------------------------------- */
static void render_background(void) {
    float t = g_state.sim_time_s;
    int32_t pulse = (int32_t)(xapp_sin(t * 1.4) * 5.0);

    for (int32_t y = 0; y < FB_H; y++) {
        uint8_t br = clamp_u8(6 + (y * 9) / FB_H);
        uint8_t bg = clamp_u8(9 + (y * 12) / FB_H);
        uint8_t bb = clamp_u8(20 + (y * 28) / FB_H + (y > 160 ? (pulse / 2) : 0));
        uint32_t col = pack_rgba(br, bg, bb);
        uint32_t *row = &g_fb[y * FB_W];
        for (int32_t x = 0; x < FB_W; x++) {
            row[x] = col;
        }
    }

    /* Subtle cyber grid inside playfield */
    for (int32_t y = PLAY_TOP + 14; y < PLAY_BOTTOM; y += 16) {
        for (int32_t x = PLAY_LEFT + 1; x < PLAY_RIGHT; x++) {
            if ((x & 1) == 0 || y == 128) {
                add_px(x, y, 24, 48, 88, 60);
            }
        }
    }
    for (int32_t x = PLAY_LEFT + 16; x < PLAY_RIGHT; x += 20) {
        for (int32_t y = PLAY_TOP + 1; y < PLAY_BOTTOM; y++) {
            add_px(x, y, 20, 42, 82, 46);
        }
    }
    /* Grid intersection nodes */
    for (int32_t y = PLAY_TOP + 14; y < PLAY_BOTTOM; y += 16) {
        for (int32_t x = PLAY_LEFT + 16; x < PLAY_RIGHT; x += 20) {
            add_px(x, y, 60, 140, 210, 68);
        }
    }

    /* Soft ambient cyber horizon glow behind paddle */
    add_rect(PLAY_LEFT + 1, 198, PLAY_RIGHT - PLAY_LEFT - 2, 36, 18, 92, 165, 22);
    add_rect(PLAY_LEFT + 1, 222, PLAY_RIGHT - PLAY_LEFT - 2, 12, 32, 150, 220, 32);

    /* Top HUD strip backdrop */
    fill_rect(0, 0, FB_W, PLAY_TOP, 8, 12, 26);
    fill_rect(0, PLAY_TOP - 1, FB_W, 1, 44, 155, 235);
    add_rect(0, PLAY_TOP, FB_W, 2, 34, 185, 255, 48);

    /* Playfield neon frame */
    uint8_t fr = 48, fg = 186, fb = 248;
    if (g_fx.border_flash_ms > 0.0f) {
        float k = clampf(g_fx.border_flash_ms / 180.0f, 0.0f, 1.0f);
        fr = clamp_u8((int32_t)(fr + (g_fx.border_flash_r - fr) * k));
        fg = clamp_u8((int32_t)(fg + (g_fx.border_flash_g - fg) * k));
        fb = clamp_u8((int32_t)(fb + (g_fx.border_flash_b - fb) * k));
    }
    fill_rect(PLAY_LEFT, PLAY_TOP, PLAY_RIGHT - PLAY_LEFT + 1, 1, fr, fg, fb);
    fill_rect(PLAY_LEFT, PLAY_TOP, 1, PLAY_BOTTOM - PLAY_TOP + 1, fr, fg, fb);
    fill_rect(PLAY_RIGHT, PLAY_TOP, 1, PLAY_BOTTOM - PLAY_TOP + 1, fr, fg, fb);
    fill_rect(PLAY_LEFT, PLAY_BOTTOM, PLAY_RIGHT - PLAY_LEFT + 1, 1, 26, 62, 108);
    /* Inner subtle glow along walls */
    add_rect(PLAY_LEFT + 1, PLAY_TOP + 1, 2, PLAY_BOTTOM - PLAY_TOP - 1, fr, fg, fb, 40);
    add_rect(PLAY_RIGHT - 2, PLAY_TOP + 1, 2, PLAY_BOTTOM - PLAY_TOP - 1, fr, fg, fb, 40);
}

static void render_bricks(int32_t ox, int32_t oy) {
    float t = g_state.sim_time_s;
    for (int32_t row = 0; row < BRICK_ROWS; row++) {
        for (int32_t col = 0; col < BRICK_COLS; col++) {
            const Brick *bk = &g_state.bricks[row * BRICK_COLS + col];
            if (bk->hp <= 0) continue;

            int32_t bx = BRICK_START_X + col * (BRICK_W + BRICK_GAP_X) + ox;
            int32_t by = BRICK_START_Y + row * (BRICK_H + BRICK_GAP_Y) + oy;

            uint8_t r, g, b;
            get_brick_color(bk->row_color, bk->type, &r, &g, &b);

            if (bk->type == BRICK_TYPE_BONUS) {
                float shim = 0.85f + 0.15f * (float)xapp_sin(t * 7.0 + col * 0.9 + row);
                r = clamp_u8((int32_t)(r * shim + 20.0f));
                g = clamp_u8((int32_t)(g * shim + 12.0f));
                b = clamp_u8((int32_t)(b * shim));
            }
            if (bk->flash_ms > 0.0f) {
                r = clamp_u8((int32_t)r + 95);
                g = clamp_u8((int32_t)g + 95);
                b = clamp_u8((int32_t)b + 95);
            }

            /* Soft drop shadow & neon glow */
            add_rect(bx - 1, by - 1, BRICK_W + 2, BRICK_H + 2, r, g, b, 34);
            fill_rect(bx + 1, by + BRICK_H, BRICK_W, 1, 6, 8, 18);

            /* Core body */
            fill_rect(bx, by, BRICK_W, BRICK_H, r, g, b);

            /* Top glossy voxel sheen */
            uint8_t hi_r = clamp_u8((int32_t)r + 75);
            uint8_t hi_g = clamp_u8((int32_t)g + 75);
            uint8_t hi_b = clamp_u8((int32_t)b + 75);
            fill_rect(bx, by, BRICK_W, 2, hi_r, hi_g, hi_b);
            fill_rect(bx, by, 2, BRICK_H - 1, hi_r, hi_g, hi_b);

            /* Bottom & right dark bevel */
            uint8_t lo_r = clamp_u8(((int32_t)r * 45) / 100);
            uint8_t lo_g = clamp_u8(((int32_t)g * 45) / 100);
            uint8_t lo_b = clamp_u8(((int32_t)b * 45) / 100);
            fill_rect(bx + 1, by + BRICK_H - 2, BRICK_W - 1, 2, lo_r, lo_g, lo_b);
            fill_rect(bx + BRICK_W - 2, by + 1, 2, BRICK_H - 1, lo_r, lo_g, lo_b);

            /* Inner facet stripe */
            blend_rect(bx + 3, by + 3, BRICK_W - 6, 2, 255, 255, 255, 42);

            if (bk->type == BRICK_TYPE_BONUS) {
                /* Center diamond star glyph */
                fill_rect(bx + BRICK_W / 2 - 2, by + 4, 4, 2, 255, 255, 235);
                fill_rect(bx + BRICK_W / 2 - 1, by + 3, 2, 4, 255, 255, 235);
            } else if (bk->type == BRICK_TYPE_ARMOR) {
                /* Corner rivets */
                put_px(bx + 3, by + 3, 255, 255, 255);
                put_px(bx + BRICK_W - 4, by + 3, 255, 255, 255);
                /* Crack marks when damaged */
                if (bk->hp < bk->max_hp) {
                    put_px(bx + 10, by + 2, 20, 20, 35);
                    put_px(bx + 11, by + 3, 20, 20, 35);
                    put_px(bx + 12, by + 4, 20, 20, 35);
                    put_px(bx + 11, by + 5, 20, 20, 35);
                    put_px(bx + 13, by + 6, 20, 20, 35);
                    put_px(bx + 18, by + 3, 20, 20, 35);
                    put_px(bx + 17, by + 4, 20, 20, 35);
                    put_px(bx + 18, by + 5, 20, 20, 35);
                }
            }
        }
    }
}

static void render_paddle(int32_t ox, int32_t oy) {
    int32_t px = (int32_t)(g_state.paddle_x + 0.5f) + ox;
    int32_t py = (int32_t)(PADDLE_Y + 0.5f) + oy;
    int32_t pw = (int32_t)(g_state.paddle_w + 0.5f);

    uint8_t core_r = 52, core_g = 216, core_b = 255;
    if (g_state.wide_timer_ms > 0.0f) {
        core_r = 68; core_g = 255; core_b = 156;
    }
    if (g_fx.paddle_flash_ms > 0.0f) {
        core_r = clamp_u8((int32_t)core_r + 95);
        core_g = clamp_u8((int32_t)core_g + 95);
        core_b = clamp_u8((int32_t)core_b + 95);
    }

    /* Ambient floor glow */
    add_rect(px - 2, py - 2, pw + 4, PADDLE_H + 5, core_r, core_g, core_b, 38);

    /* Metallic main body */
    fill_rect(px, py, pw, PADDLE_H, 42, 58, 96);
    fill_rect(px + 1, py, pw - 2, 2, 180, 224, 255);
    fill_rect(px + 1, py + PADDLE_H - 2, pw - 2, 2, 20, 28, 52);

    /* Glowing neon endcaps */
    fill_rect(px, py + 1, 5, PADDLE_H - 2, 255, 86, 178);
    fill_rect(px + 1, py + 2, 3, PADDLE_H - 4, 255, 200, 232);
    fill_rect(px + pw - 5, py + 1, 5, PADDLE_H - 2, 255, 86, 178);
    fill_rect(px + pw - 4, py + 2, 3, PADDLE_H - 4, 255, 200, 232);

    /* Center energy bar */
    fill_rect(px + 6, py + 2, pw - 12, 3, core_r, core_g, core_b);
    fill_rect(px + 9, py + 2, pw - 18, 1, 240, 252, 255);

    /* Wide powerup countdown bar directly beneath paddle */
    if (g_state.wide_timer_ms > 0.0f) {
        int32_t bar_w = (int32_t)(((float)(pw - 4) * g_state.wide_timer_ms) / 12000.0f);
        bar_w = clampi(bar_w, 0, pw - 4);
        fill_rect(px + 2, py + PADDLE_H + 2, pw - 4, 2, 16, 48, 32);
        fill_rect(px + 2, py + PADDLE_H + 2, bar_w, 2, 68, 255, 156);
    }
}

static void render_balls(int32_t ox, int32_t oy) {
    /* Aim guide when waiting to launch */
    if (g_state.launch_wait && !g_state.game_over && g_state.balls[0].active) {
        float bx = g_state.balls[0].x + (float)ox;
        float by = g_state.balls[0].y + (float)oy;
        float sway = (float)xapp_sin(g_state.sim_time_s * 3.0) * 0.22f;
        for (int32_t step = 1; step <= 5; step++) {
            float d = (float)step * 7.0f;
            int32_t ax = (int32_t)(bx + (float)xapp_sin(sway) * d);
            int32_t ay = (int32_t)(by - (float)xapp_cos(sway) * d);
            add_rect(ax - 1, ay - 1, 2, 2, 92, 232, 255, (uint8_t)(210 - step * 32));
        }
    }

    for (int32_t i = 0; i < MAX_BALLS; i++) {
        const Ball *b = &g_state.balls[i];
        if (!b->active) continue;

        uint8_t tr_r = (i == 0) ? 72 : 255;
        uint8_t tr_g = (i == 0) ? 228 : 112;
        uint8_t tr_b = (i == 0) ? 255 : 210;

        /* Comet trail */
        for (int32_t t = 0; t < b->trail_count; t++) {
            int32_t idx = (b->trail_idx - 1 - t + TRAIL_LEN * 2) % TRAIL_LEN;
            int32_t tx = (int32_t)(b->trail_x[idx] + 0.5f) + ox;
            int32_t ty = (int32_t)(b->trail_y[idx] + 0.5f) + oy;
            int32_t alpha = 115 - t * 14;
            if (alpha <= 0) continue;
            int32_t rad = t < 3 ? 2 : 1;
            draw_circle_fill(tx, ty, rad, tr_r, tr_g, tr_b, (uint8_t)alpha);
        }

        int32_t bx = (int32_t)(b->x + 0.5f) + ox;
        int32_t by = (int32_t)(b->y + 0.5f) + oy;

        /* Outer glow */
        draw_circle_fill(bx, by, 5, tr_r, tr_g, tr_b, 55);
        /* Ball body */
        draw_circle_fill(bx, by, 3, tr_r, tr_g, tr_b, 255);
        draw_circle_fill(bx, by, 2, 245, 252, 255, 255);
        put_px(bx - 1, by - 1, 255, 255, 255);
    }
}

static void render_powerups(int32_t ox, int32_t oy) {
    float t = g_state.sim_time_s;
    for (int32_t i = 0; i < MAX_POWERUPS; i++) {
        const Powerup *p = &g_state.powerups[i];
        if (!p->active) continue;

        int32_t x = (int32_t)(p->x - POWERUP_W * 0.5f + 0.5f) + ox;
        int32_t y = (int32_t)(p->y - POWERUP_H * 0.5f + 0.5f) + oy;
        uint8_t r = 60, g = 238, b = 255;
        char glyph[2] = "M";
        if (p->kind == PWR_WIDE) {
            r = 68; g = 255; b = 152;
            glyph[0] = 'W';
        } else if (p->kind == PWR_BONUS) {
            r = 255; g = 212; b = 52;
            glyph[0] = '+';
        } else {
            if (((int32_t)(t * 10.0f) & 1) == 0) {
                r = 255; g = 92; b = 212;
            }
        }

        add_rect(x - 1, y - 1, (int32_t)POWERUP_W + 2, (int32_t)POWERUP_H + 2, r, g, b, 68);
        fill_rect(x, y, (int32_t)POWERUP_W, (int32_t)POWERUP_H, r, g, b);
        fill_rect(x + 1, y + 1, (int32_t)POWERUP_W - 2, (int32_t)POWERUP_H - 2, 16, 22, 44);
        draw_text_3x5(x + 5, y + 2, glyph, 1, r, g, b);
    }
}

static void render_fx(int32_t ox, int32_t oy) {
    for (int32_t i = 0; i < MAX_PARTICLES; i++) {
        const Particle *p = &g_fx.particles[i];
        if (p->life_ms <= 0.0f) continue;
        float frac = clampf(p->life_ms / p->max_life_ms, 0.0f, 1.0f);
        uint8_t alpha = (uint8_t)(frac * 255.0f);
        int32_t px = (int32_t)(p->x + 0.5f) + ox;
        int32_t py = (int32_t)(p->y + 0.5f) + oy;
        add_rect(px, py, p->size, p->size, p->r, p->g, p->b, alpha);
    }

    for (int32_t i = 0; i < MAX_POPUPS; i++) {
        const Popup *pop = &g_fx.popups[i];
        if (pop->life_ms <= 0.0f) continue;
        int32_t w = text_width_3x5(pop->text, 1);
        int32_t px = (int32_t)(pop->x + 0.5f) - w / 2 + ox;
        int32_t py = (int32_t)(pop->y + 0.5f) + oy;
        draw_text_shadow(px, py, pop->text, 1, pop->r, pop->g, pop->b);
    }
}

static void render_hud(void) {
    char num[16];

    /* SCORE */
    draw_text_shadow(10, 4, "SCORE", 1, 110, 210, 255);
    int_to_str(g_state.score, num, 6);
    draw_text_shadow(10, 12, num, 1, 245, 252, 255);

    /* HIGH SCORE */
    draw_text_shadow(92, 4, "HI", 1, 255, 198, 72);
    int_to_str(g_state.high_score, num, 6);
    draw_text_shadow(92, 12, num, 1, 255, 232, 148);

    /* LVL */
    draw_text_shadow(178, 4, "LVL", 1, 86, 255, 178);
    int_to_str(g_state.level, num, 2);
    draw_text_shadow(180, 12, num, 1, 240, 255, 246);

    /* LIVES */
    draw_text_shadow(242, 4, "LIVES", 1, 255, 98, 178);
    int32_t hearts = clampi(g_state.lives, 0, 5);
    for (int32_t i = 0; i < 3; i++) {
        int32_t lx = 244 + i * 16;
        int32_t ly = 13;
        if (i < hearts) {
            fill_rect(lx, ly, 11, 4, 255, 76, 168);
            fill_rect(lx + 1, ly + 1, 9, 2, 255, 200, 232);
        } else {
            fill_rect(lx, ly, 11, 4, 42, 28, 52);
            fill_rect(lx + 1, ly + 1, 9, 2, 20, 14, 28);
        }
    }
    if (hearts > 3) {
        draw_text_shadow(292, 12, "+", 1, 255, 120, 190);
    }

    /* Overlay banners */
    if (g_state.game_over) {
        blend_rect(48, 108, 224, 62, 6, 10, 24, 215);
        fill_rect(48, 108, 224, 1, 255, 76, 148);
        fill_rect(48, 169, 224, 1, 255, 76, 148);
        fill_rect(48, 108, 1, 62, 255, 76, 148);
        fill_rect(271, 108, 1, 62, 255, 76, 148);

        const char *msg = "GAME OVER";
        int32_t mw = text_width_3x5(msg, 2);
        draw_text_shadow(FB_W / 2 - mw / 2, 119, msg, 2, 255, 86, 152);

        char sbuf[16];
        int_to_str(g_state.score, sbuf, 1);
        int32_t sw = text_width_3x5(sbuf, 1);
        draw_text_shadow(FB_W / 2 - sw / 2, 138, sbuf, 1, 255, 220, 92);

        const char *sub = "PRESS SPACE TO RESTART";
        int32_t subw = text_width_3x5(sub, 1);
        if (((int32_t)(g_state.sim_time_s * 3.0f) & 1) == 0) {
            draw_text_shadow(FB_W / 2 - subw / 2, 152, sub, 1, 110, 232, 255);
        }
    } else if (g_state.stage_clear_ms > 0.0f) {
        blend_rect(60, 122, 200, 38, 6, 14, 28, 200);
        fill_rect(60, 122, 200, 1, 68, 255, 156);
        fill_rect(60, 159, 200, 1, 68, 255, 156);
        const char *msg = "STAGE CLEAR!";
        int32_t mw = text_width_3x5(msg, 2);
        draw_text_shadow(FB_W / 2 - mw / 2, 135, msg, 2, 82, 255, 166);
    } else if (g_state.launch_wait) {
        const char *msg = "SPACE OR CLICK TO LAUNCH";
        int32_t mw = text_width_3x5(msg, 1);
        if (((int32_t)(g_state.sim_time_s * 2.5f) & 1) == 0) {
            draw_text_shadow(FB_W / 2 - mw / 2, 168, msg, 1, 142, 238, 255);
        }
    }
}

/* -------------------------------------------------------------------------
 * Exported xapp_abi_v1 Functions
 * ------------------------------------------------------------------------- */
EXPORT("xapp_init")
void xapp_init(int32_t width, int32_t height) {
    (void)width;
    (void)height;
    reset_game(0);
}

EXPORT("xapp_reset")
void xapp_reset(void) {
    reset_game(1);
}

EXPORT("xapp_step")
void xapp_step(double dt_ms) {
    if (!g_fx.initialized) {
        reset_game(0);
    }
    if (dt_ms <= 0.0) return;
    if (dt_ms > 50.0) dt_ms = 50.0; /* clamp huge tab-switch spikes */
    float fdt = (float)dt_ms;

    g_state.sim_time_s += fdt * 0.001f;
    step_fx(fdt);

    if (g_state.game_over) {
        return;
    }

    step_paddle(fdt);

    if (g_state.stage_clear_ms > 0.0f) {
        g_state.stage_clear_ms -= fdt;
        if (g_state.stage_clear_ms <= 0.0f) {
            g_state.level++;
            build_level(g_state.level);
        }
        return;
    }

    /* Waiting to launch: keep ball locked to paddle */
    if (g_state.launch_wait) {
        g_state.balls[0].active = 1;
        g_state.balls[0].x = g_state.paddle_x + g_state.paddle_w * 0.5f;
        g_state.balls[0].y = PADDLE_Y - BALL_RADIUS - 1.5f;
        g_state.balls[0].trail_count = 0;
        return;
    }

    /* Update powerups */
    float dt_s = fdt * 0.001f;
    for (int32_t i = 0; i < MAX_POWERUPS; i++) {
        Powerup *p = &g_state.powerups[i];
        if (!p->active) continue;
        p->y += p->vy * dt_s;
        if (p->y - POWERUP_H * 0.5f <= PADDLE_Y + (float)PADDLE_H &&
            p->y + POWERUP_H * 0.5f >= PADDLE_Y - 1.0f &&
            p->x + POWERUP_W * 0.5f >= g_state.paddle_x &&
            p->x - POWERUP_W * 0.5f <= g_state.paddle_x + g_state.paddle_w) {
            p->active = 0;
            apply_powerup(p->kind, p->x, PADDLE_Y);
        } else if (p->y > (float)PLAY_BOTTOM + 8.0f) {
            p->active = 0;
        }
    }

    /* Sub-stepped ball simulation prevents tunneling */
    int32_t active_balls = 0;
    for (int32_t i = 0; i < MAX_BALLS; i++) {
        Ball *b = &g_state.balls[i];
        if (!b->active) continue;

        float dist = (float)xapp_sqrt(b->vx * b->vx + b->vy * b->vy) * dt_s;
        int32_t steps = 1 + (int32_t)(dist / 2.2f);
        if (steps > 8) steps = 8;
        float sub_dt_s = dt_s / (float)steps;

        for (int32_t s = 0; s < steps; s++) {
            step_ball_collisions(b, sub_dt_s);
        }
        record_ball_trail(b);

        if (b->y - BALL_RADIUS > (float)PLAY_BOTTOM + 4.0f) {
            b->active = 0;
            spawn_burst(b->x, (float)PLAY_BOTTOM - 2.0f, 255, 86, 132, 12, 85.0f);
        } else {
            active_balls++;
        }
    }

    /* Level clear check */
    if (g_state.bricks_remaining <= 0) {
        add_score(500 * g_state.level);
        g_state.stage_clear_ms = 1400.0f;
        clear_balls_and_powerups();
        trigger_border_flash(68, 255, 156, 320.0f);
        spawn_burst(160.0f, 110.0f, 68, 255, 156, 28, 130.0f);
        spawn_burst(160.0f, 110.0f, 255, 220, 72, 18, 115.0f);
        sfx_level_clear();
        return;
    }

    /* All balls lost */
    if (active_balls == 0) {
        g_state.lives--;
        g_state.combo = 0;
        trigger_shake(3.0f, 220.0f);
        trigger_border_flash(255, 68, 110, 260.0f);
        sfx_life_lost();

        if (g_state.lives <= 0) {
            g_state.lives = 0;
            g_state.game_over = 1;
            clear_balls_and_powerups();
        } else {
            g_state.wide_timer_ms = 0.0f;
            g_state.paddle_w = PADDLE_BASE_W;
            g_state.paddle_x = clampf(
                g_state.paddle_x,
                (float)PLAY_LEFT + 2.0f,
                (float)PLAY_RIGHT - 1.0f - g_state.paddle_w
            );
            reset_ball_on_paddle();
        }
    }
}

EXPORT("xapp_render")
void xapp_render(void) {
    int32_t ox = 0, oy = 0;
    if (g_fx.shake_ms > 0.0f) {
        float k = clampf(g_fx.shake_ms / 180.0f, 0.0f, 1.0f) * g_fx.shake_mag;
        ox = (int32_t)((rng_next_f() * 2.0f - 1.0f) * k);
        oy = (int32_t)((rng_next_f() * 2.0f - 1.0f) * k);
    }

    render_background();
    render_bricks(ox, oy);
    render_powerups(ox, oy);
    render_paddle(ox, oy);
    render_balls(ox, oy);
    render_fx(ox, oy);
    render_hud();
}

EXPORT("xapp_on_key")
void xapp_on_key(int32_t key_code, int32_t down) {
    uint8_t is_down = down ? 1 : 0;
    if (key_code == KEY_LEFT || key_code == KEY_A) {
        g_fx.key_left = is_down;
    } else if (key_code == KEY_RIGHT || key_code == KEY_D) {
        g_fx.key_right = is_down;
    } else if (key_code == KEY_SPACE) {
        if (is_down && !g_fx.key_space_prev) {
            launch_now();
        }
        g_fx.key_space_prev = is_down;
    } else if (key_code == KEY_R && is_down && g_state.game_over) {
        reset_game(1);
    }
}

EXPORT("xapp_on_pointer")
void xapp_on_pointer(int32_t x, int32_t y, int32_t buttons, int32_t event_type) {
    (void)y;
    (void)buttons;
    if (event_type == 0 || event_type == 1) {
        g_fx.ptr_active = 1;
        g_fx.ptr_x = (float)clampi(x, PLAY_LEFT, PLAY_RIGHT);
        /* Immediately snap target closer on touch/click for snappy feel */
        if (event_type == 1) {
            float min_x = (float)PLAY_LEFT + 2.0f;
            float max_x = (float)PLAY_RIGHT - 1.0f - g_state.paddle_w;
            g_state.paddle_x = clampf(g_fx.ptr_x - g_state.paddle_w * 0.5f, min_x, max_x);
            g_state.paddle_target_x = g_state.paddle_x;
            if (g_state.game_over || g_state.launch_wait) {
                launch_now();
            }
        }
    }
}

EXPORT("xapp_get_framebuffer_ptr")
int32_t xapp_get_framebuffer_ptr(void) {
    return (int32_t)(uintptr_t)g_fb;
}

EXPORT("xapp_get_framebuffer_width")
int32_t xapp_get_framebuffer_width(void) {
    return FB_W;
}

EXPORT("xapp_get_framebuffer_height")
int32_t xapp_get_framebuffer_height(void) {
    return FB_H;
}

EXPORT("xapp_get_state_ptr")
int32_t xapp_get_state_ptr(void) {
    return (int32_t)(uintptr_t)&g_state;
}

EXPORT("xapp_get_state_size")
int32_t xapp_get_state_size(void) {
    return (int32_t)sizeof(GameState);
}

EXPORT("xapp_load_state")
void xapp_load_state(int32_t ptr, int32_t len) {
    if (ptr == 0 || len != (int32_t)sizeof(GameState)) {
        reset_game(0);
        return;
    }

    const GameState *src = (const GameState *)(uintptr_t)ptr;
    if (src->magic != STATE_MAGIC ||
        src->version != STATE_VERSION ||
        src->struct_size != (uint32_t)sizeof(GameState)) {
        reset_game(0);
        return;
    }

    if (src != &g_state) {
        copy_bytes(&g_state, src, (uint32_t)sizeof(GameState));
    }

    /* Sanitize restored values & clear transient input/FX */
    zero_bytes(&g_fx, (uint32_t)sizeof(TransientFX));
    g_fx.initialized = 1;

    if (g_state.rng_state == 0u) g_state.rng_state = 0x51A7C0DEu;
    if (g_state.level < 1) g_state.level = 1;
    if (g_state.lives < 0) g_state.lives = 0;
    if (g_state.lives > 9) g_state.lives = 9;
    if (g_state.score < 0) g_state.score = 0;
    if (g_state.high_score < g_state.score) g_state.high_score = g_state.score;

    g_state.paddle_w = clampf(g_state.paddle_w, PADDLE_BASE_W, PADDLE_WIDE_W);
    float max_x = (float)PLAY_RIGHT - 1.0f - g_state.paddle_w;
    g_state.paddle_x = clampf(g_state.paddle_x, (float)PLAY_LEFT + 2.0f, max_x);
    g_state.paddle_target_x = clampf(g_state.paddle_target_x, (float)PLAY_LEFT + 2.0f, max_x);

    int32_t rem = 0;
    for (int32_t i = 0; i < BRICK_COUNT; i++) {
        if (g_state.bricks[i].hp > 0) {
            if (g_state.bricks[i].hp > 5) g_state.bricks[i].hp = 5;
            rem++;
        }
        if (g_state.bricks[i].flash_ms < 0.0f || g_state.bricks[i].flash_ms > 500.0f) {
            g_state.bricks[i].flash_ms = 0.0f;
        }
    }
    g_state.bricks_remaining = rem;

    int32_t active_balls = 0;
    for (int32_t i = 0; i < MAX_BALLS; i++) {
        if (g_state.balls[i].active) {
            if (g_state.balls[i].trail_count > TRAIL_LEN) {
                g_state.balls[i].trail_count = TRAIL_LEN;
            }
            if (g_state.balls[i].trail_idx >= TRAIL_LEN) {
                g_state.balls[i].trail_idx = 0;
            }
            active_balls++;
        }
    }
    if (!g_state.game_over && active_balls == 0 && g_state.stage_clear_ms <= 0.0f) {
        reset_ball_on_paddle();
    }
}

/* -------------------------------------------------------------------------
 * App-Specific Exports
 * ------------------------------------------------------------------------- */
EXPORT("get_score")
int32_t get_score(void) {
    return g_state.score;
}

EXPORT("get_level")
int32_t get_level(void) {
    return g_state.level;
}

EXPORT("get_lives")
int32_t get_lives(void) {
    return g_state.lives;
}

EXPORT("launch_ball")
void launch_ball(void) {
    launch_now();
}
