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

#define FB_W 320
#define FB_H 200
#define NUM_TRACKS 4
#define NUM_STEPS 16
#define SCOPE_W 172
#define SCOPE_H 38
#define SCOPE_X 8
#define SCOPE_Y 12

#define SYNTH_MAGIC   0x5853594Eu /* "XSYN" */
#define SYNTH_VERSION 1u

#define PI 3.14159265358979323846
#define TAU 6.28318530717958647692

/* Serializable state struct (< 512 bytes) */
typedef struct {
    uint32_t magic;
    uint32_t version;
    uint8_t  steps[NUM_TRACKS][NUM_STEPS];
    uint8_t  bass_notes[NUM_STEPS];
    uint8_t  muted[NUM_TRACKS];
    uint8_t  playing;
    uint8_t  current_step;
    uint8_t  preset_id;
    uint8_t  swing;
    int32_t  bpm;
    uint32_t reserved;
} SynthState;

static SynthState g_state;
static uint32_t g_fb[FB_W * FB_H];

/* Runtime-only visual/audio state (not serialized) */
static double  g_step_accum_ms = 0.0;
static double  g_anim_time = 0.0;
static double  g_scope_phase = 0.0;
static double  g_voice_env[NUM_TRACKS];
static double  g_voice_freq[NUM_TRACKS];
static double  g_voice_phase[NUM_TRACKS];
static float   g_scope_buf[SCOPE_W];
static float   g_step_flash[NUM_TRACKS][NUM_STEPS];
static int32_t g_last_trig_track = 3;
static int32_t g_last_bass_note = 33;
static int32_t g_hover_track = -1;
static int32_t g_hover_step = -1;
static int32_t g_hover_mute = 0;
static int32_t g_initialized = 0;
static uint32_t g_rng_state = 0x9E3779B9u;

/* ---- Color helpers (RGBA8888 little-endian: 0xAABBGGRR) ---- */
static inline uint32_t rgba(uint32_t r, uint32_t g, uint32_t b) {
    if (r > 255u) r = 255u;
    if (g > 255u) g = 255u;
    if (b > 255u) b = 255u;
    return 0xFF000000u | (b << 16) | (g << 8) | r;
}

static inline uint32_t blend_rgb(uint32_t dst, uint32_t src, uint32_t alpha) {
    if (alpha == 0u) return dst;
    if (alpha >= 255u) return src | 0xFF000000u;
    uint32_t dr = dst & 0xFFu;
    uint32_t dg = (dst >> 8) & 0xFFu;
    uint32_t db = (dst >> 16) & 0xFFu;
    uint32_t sr = src & 0xFFu;
    uint32_t sg = (src >> 8) & 0xFFu;
    uint32_t sb = (src >> 16) & 0xFFu;
    uint32_t inv = 255u - alpha;
    uint32_t r = (dr * inv + sr * alpha + 127u) / 255u;
    uint32_t g = (dg * inv + sg * alpha + 127u) / 255u;
    uint32_t b = (db * inv + sb * alpha + 127u) / 255u;
    return rgba(r, g, b);
}

static inline uint32_t mix_rgb(uint32_t a, uint32_t b, double t) {
    if (t <= 0.0) return a;
    if (t >= 1.0) return b;
    return blend_rgb(a, b, (uint32_t)(t * 255.0 + 0.5));
}

static inline uint32_t scale_rgb(uint32_t c, double f) {
    if (f <= 0.0) return 0xFF000000u;
    uint32_t r = (uint32_t)((double)(c & 0xFFu) * f);
    uint32_t g = (uint32_t)((double)((c >> 8) & 0xFFu) * f);
    uint32_t b = (uint32_t)((double)((c >> 16) & 0xFFu) * f);
    return rgba(r, g, b);
}

static inline void put_px(int32_t x, int32_t y, uint32_t col) {
    if (x >= 0 && x < FB_W && y >= 0 && y < FB_H) {
        g_fb[y * FB_W + x] = col;
    }
}

static inline void blend_px(int32_t x, int32_t y, uint32_t col, uint32_t alpha) {
    if (x >= 0 && x < FB_W && y >= 0 && y < FB_H) {
        int32_t idx = y * FB_W + x;
        g_fb[idx] = blend_rgb(g_fb[idx], col, alpha);
    }
}

static void fill_rect(int32_t x, int32_t y, int32_t w, int32_t h, uint32_t col) {
    int32_t x0 = x < 0 ? 0 : x;
    int32_t y0 = y < 0 ? 0 : y;
    int32_t x1 = (x + w) > FB_W ? FB_W : (x + w);
    int32_t y1 = (y + h) > FB_H ? FB_H : (y + h);
    for (int32_t py = y0; py < y1; py++) {
        uint32_t *row = &g_fb[py * FB_W];
        for (int32_t px = x0; px < x1; px++) {
            row[px] = col;
        }
    }
}

static void blend_rect(int32_t x, int32_t y, int32_t w, int32_t h, uint32_t col, uint32_t alpha) {
    int32_t x0 = x < 0 ? 0 : x;
    int32_t y0 = y < 0 ? 0 : y;
    int32_t x1 = (x + w) > FB_W ? FB_W : (x + w);
    int32_t y1 = (y + h) > FB_H ? FB_H : (y + h);
    for (int32_t py = y0; py < y1; py++) {
        uint32_t *row = &g_fb[py * FB_W];
        for (int32_t px = x0; px < x1; px++) {
            row[px] = blend_rgb(row[px], col, alpha);
        }
    }
}

static void stroke_rect(int32_t x, int32_t y, int32_t w, int32_t h, uint32_t col) {
    if (w <= 0 || h <= 0) return;
    fill_rect(x, y, w, 1, col);
    fill_rect(x, y + h - 1, w, 1, col);
    fill_rect(x, y, 1, h, col);
    fill_rect(x + w - 1, y, 1, h, col);
}

static void draw_line_v(int32_t x, int32_t y0, int32_t y1, uint32_t col, uint32_t alpha) {
    if (y0 > y1) { int32_t t = y0; y0 = y1; y1 = t; }
    for (int32_t y = y0; y <= y1; y++) {
        blend_px(x, y, col, alpha);
    }
}

static float fast_noise(void) {
    g_rng_state ^= g_rng_state << 13;
    g_rng_state ^= g_rng_state >> 17;
    g_rng_state ^= g_rng_state << 5;
    return (float)((int32_t)(g_rng_state & 0xFFFFu) - 32768) / 32768.0f;
}

static double midi_to_hz(int32_t note) {
    return 440.0 * xapp_pow(2.0, ((double)note - 69.0) / 12.0);
}

/* ---- Minimal crisp 3x5 bitmap font ---- */
static uint16_t glyph_3x5(char c) {
    /* 15 bits packed row-major: 5 rows x 3 bits */
    switch (c) {
        case '0': return (7<<12)|(5<<9)|(5<<6)|(5<<3)|7;
        case '1': return (2<<12)|(6<<9)|(2<<6)|(2<<3)|7;
        case '2': return (7<<12)|(1<<9)|(7<<6)|(4<<3)|7;
        case '3': return (7<<12)|(1<<9)|(7<<6)|(1<<3)|7;
        case '4': return (5<<12)|(5<<9)|(7<<6)|(1<<3)|1;
        case '5': return (7<<12)|(4<<9)|(7<<6)|(1<<3)|7;
        case '6': return (7<<12)|(4<<9)|(7<<6)|(5<<3)|7;
        case '7': return (7<<12)|(1<<9)|(2<<6)|(2<<3)|2;
        case '8': return (7<<12)|(5<<9)|(7<<6)|(5<<3)|7;
        case '9': return (7<<12)|(5<<9)|(7<<6)|(1<<3)|7;
        case 'A': return (2<<12)|(5<<9)|(7<<6)|(5<<3)|5;
        case 'B': return (6<<12)|(5<<9)|(6<<6)|(5<<3)|6;
        case 'C': return (3<<12)|(4<<9)|(4<<6)|(4<<3)|3;
        case 'D': return (6<<12)|(5<<9)|(5<<6)|(5<<3)|6;
        case 'E': return (7<<12)|(4<<9)|(6<<6)|(4<<3)|7;
        case 'F': return (7<<12)|(4<<9)|(6<<6)|(4<<3)|4;
        case 'G': return (3<<12)|(4<<9)|(5<<6)|(5<<3)|3;
        case 'H': return (5<<12)|(5<<9)|(7<<6)|(5<<3)|5;
        case 'I': return (7<<12)|(2<<9)|(2<<6)|(2<<3)|7;
        case 'J': return (1<<12)|(1<<9)|(1<<6)|(5<<3)|2;
        case 'K': return (5<<12)|(5<<9)|(6<<6)|(5<<3)|5;
        case 'L': return (4<<12)|(4<<9)|(4<<6)|(4<<3)|7;
        case 'M': return (5<<12)|(7<<9)|(7<<6)|(5<<3)|5;
        case 'N': return (6<<12)|(5<<9)|(5<<6)|(5<<3)|5;
        case 'O': return (2<<12)|(5<<9)|(5<<6)|(5<<3)|2;
        case 'P': return (6<<12)|(5<<9)|(6<<6)|(4<<3)|4;
        case 'Q': return (2<<12)|(5<<9)|(5<<6)|(7<<3)|1;
        case 'R': return (6<<12)|(5<<9)|(6<<6)|(5<<3)|5;
        case 'S': return (3<<12)|(4<<9)|(2<<6)|(1<<3)|6;
        case 'T': return (7<<12)|(2<<9)|(2<<6)|(2<<3)|2;
        case 'U': return (5<<12)|(5<<9)|(5<<6)|(5<<3)|7;
        case 'V': return (5<<12)|(5<<9)|(5<<6)|(5<<3)|2;
        case 'W': return (5<<12)|(5<<9)|(7<<6)|(7<<3)|5;
        case 'X': return (5<<12)|(5<<9)|(2<<6)|(5<<3)|5;
        case 'Y': return (5<<12)|(5<<9)|(2<<6)|(2<<3)|2;
        case 'Z': return (7<<12)|(1<<9)|(2<<6)|(4<<3)|7;
        case ':': return (0<<12)|(2<<9)|(0<<6)|(2<<3)|0;
        case '-': return (0<<12)|(0<<9)|(7<<6)|(0<<3)|0;
        case '/': return (1<<12)|(1<<9)|(2<<6)|(4<<3)|4;
        case '<': return (1<<12)|(2<<9)|(4<<6)|(2<<3)|1;
        case '>': return (4<<12)|(2<<9)|(1<<6)|(2<<3)|4;
        case '.': return (0<<12)|(0<<9)|(0<<6)|(0<<3)|2;
        case '#': return (5<<12)|(7<<9)|(5<<6)|(7<<3)|5;
        case '%': return (5<<12)|(1<<9)|(2<<6)|(4<<3)|5;
        default:  return 0;
    }
}

static void draw_char(int32_t x, int32_t y, char c, uint32_t col, int32_t scale) {
    if (c >= 'a' && c <= 'z') c = (char)(c - 32);
    if (c == ' ') return;
    uint16_t bits = glyph_3x5(c);
    for (int32_t ry = 0; ry < 5; ry++) {
        uint32_t row = (bits >> ((4 - ry) * 3)) & 7u;
        for (int32_t rx = 0; rx < 3; rx++) {
            if ((row >> (2 - rx)) & 1u) {
                fill_rect(x + rx * scale, y + ry * scale, scale, scale, col);
            }
        }
    }
}

static void draw_text(int32_t x, int32_t y, const char *s, uint32_t col, int32_t scale) {
    int32_t cx = x;
    int32_t adv = 4 * scale;
    while (*s) {
        draw_char(cx, y, *s, col, scale);
        cx += adv;
        s++;
    }
}

static void draw_num_pad2(int32_t x, int32_t y, int32_t v, uint32_t col, int32_t scale) {
    if (v < 0) v = 0;
    if (v > 99) v = 99;
    char buf[3];
    buf[0] = (char)('0' + (v / 10));
    buf[1] = (char)('0' + (v % 10));
    buf[2] = '\0';
    draw_text(x, y, buf, col, scale);
}

static void draw_num_pad3(int32_t x, int32_t y, int32_t v, uint32_t col, int32_t scale) {
    if (v < 0) v = 0;
    if (v > 999) v = 999;
    char buf[4];
    int32_t h = v / 100;
    buf[0] = h > 0 ? (char)('0' + h) : ' ';
    buf[1] = (char)('0' + ((v / 10) % 10));
    buf[2] = (char)('0' + (v % 10));
    buf[3] = '\0';
    draw_text(x, y, buf, col, scale);
}

static void draw_midi_note(int32_t x, int32_t y, int32_t note, uint32_t col, int32_t scale) {
    static const char *names[12] = {
        "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"
    };
    if (note < 12) note = 12;
    if (note > 96) note = 96;
    int32_t pc = note % 12;
    int32_t oct = (note / 12) - 1;
    char buf[4];
    const char *n = names[pc];
    buf[0] = n[0];
    if (n[1]) {
        buf[1] = '#';
        buf[2] = (char)('0' + oct);
        buf[3] = '\0';
    } else {
        buf[1] = (char)('0' + oct);
        buf[2] = '\0';
    }
    draw_text(x, y, buf, col, scale);
}

/* ---- Layout geometry helpers ---- */
static inline int32_t pad_x(int32_t step) {
    return 42 + step * 17 + (step / 4);
}

static inline int32_t pad_y(int32_t track) {
    return 69 + track * 28;
}

#define PAD_W 15
#define PAD_H 25

/* ---- Track visual theme ---- */
static uint32_t track_primary(int32_t t) {
    switch (t) {
        case 0:  return rgba(255, 86, 48);   /* KICK: crimson/amber */
        case 1:  return rgba(0, 212, 255);   /* SNARE: electric cyan */
        case 2:  return rgba(20, 224, 132);  /* HAT: crisp emerald */
        default: return rgba(208, 72, 255);  /* BASS: violet/magenta */
    }
}

static uint32_t track_core(int32_t t) {
    switch (t) {
        case 0:  return rgba(255, 194, 72);  /* amber core */
        case 1:  return rgba(154, 245, 255); /* bright ice cyan */
        case 2:  return rgba(152, 255, 206); /* mint core */
        default: return rgba(255, 132, 232); /* magenta glow core */
    }
}

static const char *track_label(int32_t t) {
    switch (t) {
        case 0:  return "KICK";
        case 1:  return "SNR";
        case 2:  return "HAT";
        default: return "BASS";
    }
}

static const char *preset_label(int32_t p) {
    switch (p) {
        case 0:  return "ACID HOUSE";
        case 1:  return "CYBER BRK";
        case 2:  return "AMB ARP";
        default: return "CLEAR";
    }
}

/* ---- Trigger a track sound + visual oscilloscope reaction ---- */
static void trigger_track_voice(int32_t track, int32_t step, int32_t preview) {
    double vol_scale = preview ? 0.72 : 1.0;
    if (track < 0 || track >= NUM_TRACKS) return;
    if (step < 0 || step >= NUM_STEPS) step = 0;

    g_voice_env[track] = 1.0;
    g_voice_phase[track] = 0.0;
    g_step_flash[track][step] = 1.0f;
    g_last_trig_track = track;

    switch (track) {
        case 0: /* KICK: low sine punch + tiny click transient */
            g_voice_freq[0] = 62.0;
            xapp_beep(58.0, 120.0, 0, 0.28 * vol_scale);
            xapp_beep(155.0, 22.0, 3, 0.08 * vol_scale);
            break;
        case 1: /* SNARE: bright triangle snap + square crack */
            g_voice_freq[1] = 240.0;
            xapp_beep(215.0, 72.0, 3, 0.16 * vol_scale);
            xapp_beep(690.0, 26.0, 1, 0.055 * vol_scale);
            break;
        case 2: /* HAT: crisp short high-freq tick */
            g_voice_freq[2] = 920.0;
            xapp_beep((step & 1) ? 5800.0 : 4900.0, 20.0, 1, 0.042 * vol_scale);
            break;
        case 3: { /* BASS: acid sawtooth */
            int32_t note = (int32_t)g_state.bass_notes[step];
            double hz = midi_to_hz(note);
            g_last_bass_note = note;
            g_voice_freq[3] = hz;
            xapp_beep(hz, 128.0, 2, 0.105 * vol_scale);
            break;
        }
    }
}

static void fire_current_step(void) {
    int32_t s = (int32_t)(g_state.current_step & 15u);
    for (int32_t t = 0; t < NUM_TRACKS; t++) {
        if (!g_state.muted[t] && g_state.steps[t][s]) {
            trigger_track_voice(t, s, 0);
        }
    }
}

static double step_duration_ms(int32_t step) {
    int32_t bpm = g_state.bpm;
    if (bpm < 60) bpm = 60;
    if (bpm > 200) bpm = 200;
    double base = 60000.0 / ((double)bpm * 4.0); /* 16th note duration */
    double sw = (double)g_state.swing / 100.0;
    if (sw > 0.0) {
        if ((step & 1) == 0) {
            base *= (1.0 + sw * 0.45);
        } else {
            base *= (1.0 - sw * 0.45);
        }
    }
    return base;
}

static void clear_runtime_visuals(void) {
    for (int32_t t = 0; t < NUM_TRACKS; t++) {
        g_voice_env[t] = 0.0;
        g_voice_phase[t] = 0.0;
        g_voice_freq[t] = 110.0;
        for (int32_t s = 0; s < NUM_STEPS; s++) {
            g_step_flash[t][s] = 0.0f;
        }
    }
    for (int32_t i = 0; i < SCOPE_W; i++) {
        g_scope_buf[i] = 0.0f;
    }
}

/* ---- Exported app-specific controls ---- */
__attribute__((export_name("set_bpm")))
void set_bpm(int32_t bpm) {
    if (bpm < 60) bpm = 60;
    if (bpm > 200) bpm = 200;
    g_state.bpm = bpm;
}

__attribute__((export_name("get_bpm")))
int32_t get_bpm(void) {
    return g_state.bpm;
}

__attribute__((export_name("get_current_step")))
int32_t get_current_step(void) {
    return (int32_t)(g_state.current_step & 15u);
}

__attribute__((export_name("get_preset")))
int32_t get_preset(void) {
    return (int32_t)g_state.preset_id;
}

__attribute__((export_name("get_playing")))
int32_t get_playing(void) {
    return g_state.playing ? 1 : 0;
}

__attribute__((export_name("set_playing")))
void set_playing(int32_t playing) {
    uint8_t next = playing ? 1u : 0u;
    if (next && !g_state.playing) {
        g_step_accum_ms = 0.0;
        fire_current_step();
    }
    g_state.playing = next;
}

__attribute__((export_name("get_track_mute")))
int32_t get_track_mute(int32_t track) {
    if (track < 0 || track >= NUM_TRACKS) return 0;
    return g_state.muted[track] ? 1 : 0;
}

__attribute__((export_name("toggle_track_mute")))
void toggle_track_mute(int32_t track) {
    if (track < 0 || track >= NUM_TRACKS) return;
    g_state.muted[track] = g_state.muted[track] ? 0u : 1u;
}

__attribute__((export_name("set_step")))
void set_step(int32_t track, int32_t step, int32_t on) {
    if (track < 0 || track >= NUM_TRACKS) return;
    if (step < 0 || step >= NUM_STEPS) return;
    g_state.steps[track][step] = on ? 1u : 0u;
}

__attribute__((export_name("get_step")))
int32_t get_step(int32_t track, int32_t step) {
    if (track < 0 || track >= NUM_TRACKS) return 0;
    if (step < 0 || step >= NUM_STEPS) return 0;
    return g_state.steps[track][step] ? 1 : 0;
}

__attribute__((export_name("load_preset")))
void load_preset(int32_t preset) {
    static const uint8_t acid_steps[NUM_TRACKS][NUM_STEPS] = {
        {1,0,0,0, 1,0,0,0, 1,0,0,0, 1,0,1,0}, /* KICK */
        {0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,1}, /* SNARE */
        {1,0,1,0, 0,0,1,0, 1,0,1,0, 0,0,1,1}, /* HAT */
        {1,0,1,1, 0,1,0,1, 1,0,1,0, 1,1,0,1}  /* BASS */
    };
    static const uint8_t acid_notes[NUM_STEPS] = {
        33,33,45,36, 38,40,33,43, 33,33,48,45, 40,43,38,45
    }; /* A1..C3 funky acid */

    static const uint8_t break_steps[NUM_TRACKS][NUM_STEPS] = {
        {1,0,0,1, 0,0,1,0, 0,0,1,0, 0,0,1,0}, /* KICK */
        {0,0,0,0, 1,0,0,1, 0,1,0,0, 1,0,0,1}, /* SNARE */
        {1,1,1,0, 1,1,1,1, 1,0,1,1, 1,1,1,0}, /* HAT */
        {1,0,1,0, 0,1,1,0, 1,0,0,1, 0,1,1,1}  /* BASS */
    };
    static const uint8_t break_notes[NUM_STEPS] = {
        36,36,48,39, 41,43,36,46, 36,36,48,43, 41,39,43,51
    }; /* C minor cyber break */

    static const uint8_t arp_steps[NUM_TRACKS][NUM_STEPS] = {
        {1,0,0,0, 0,0,0,0, 1,0,0,1, 0,0,0,0}, /* KICK */
        {0,0,0,0, 0,0,1,0, 0,0,0,0, 0,0,1,0}, /* SNARE */
        {0,0,1,0, 0,1,0,0, 0,1,0,0, 0,1,0,1}, /* HAT */
        {1,0,1,0, 1,1,0,1, 1,0,1,0, 1,1,1,0}  /* BASS/ARP */
    };
    static const uint8_t arp_notes[NUM_STEPS] = {
        45,48,52,55, 57,55,52,48, 43,47,50,55, 52,55,59,60
    }; /* dreamy pentatonic arp */

    static const uint8_t default_notes[NUM_STEPS] = {
        33,36,38,40, 43,45,40,38, 33,36,40,45, 48,45,43,40
    };

    if (preset < 0 || preset > 3) preset = 0;
    g_state.magic = SYNTH_MAGIC;
    g_state.version = SYNTH_VERSION;
    g_state.preset_id = (uint8_t)preset;

    for (int32_t t = 0; t < NUM_TRACKS; t++) {
        g_state.muted[t] = 0u;
    }

    if (preset == 0) {
        g_state.bpm = 124;
        g_state.swing = 0;
        for (int32_t t = 0; t < NUM_TRACKS; t++)
            for (int32_t s = 0; s < NUM_STEPS; s++)
                g_state.steps[t][s] = acid_steps[t][s];
        for (int32_t s = 0; s < NUM_STEPS; s++)
            g_state.bass_notes[s] = acid_notes[s];
    } else if (preset == 1) {
        g_state.bpm = 138;
        g_state.swing = 12;
        for (int32_t t = 0; t < NUM_TRACKS; t++)
            for (int32_t s = 0; s < NUM_STEPS; s++)
                g_state.steps[t][s] = break_steps[t][s];
        for (int32_t s = 0; s < NUM_STEPS; s++)
            g_state.bass_notes[s] = break_notes[s];
    } else if (preset == 2) {
        g_state.bpm = 96;
        g_state.swing = 8;
        for (int32_t t = 0; t < NUM_TRACKS; t++)
            for (int32_t s = 0; s < NUM_STEPS; s++)
                g_state.steps[t][s] = arp_steps[t][s];
        for (int32_t s = 0; s < NUM_STEPS; s++)
            g_state.bass_notes[s] = arp_notes[s];
    } else {
        for (int32_t t = 0; t < NUM_TRACKS; t++)
            for (int32_t s = 0; s < NUM_STEPS; s++)
                g_state.steps[t][s] = 0u;
        for (int32_t s = 0; s < NUM_STEPS; s++)
            g_state.bass_notes[s] = default_notes[s];
        g_state.swing = 0;
    }

    if (g_state.bpm < 60 || g_state.bpm > 200) g_state.bpm = 124;
    g_last_bass_note = (int32_t)g_state.bass_notes[0];
}

/* ---- Waveform synthesis for oscilloscope ---- */
static void update_scope(double dt_sec) {
    g_scope_phase += dt_sec * 18.0;
    if (g_scope_phase > 1000.0) g_scope_phase -= 1000.0;

    double decay_kick  = xapp_pow(0.0018, dt_sec);
    double decay_snare = xapp_pow(0.0005, dt_sec);
    double decay_hat   = xapp_pow(0.00001, dt_sec);
    double decay_bass  = xapp_pow(0.004, dt_sec);

    g_voice_env[0] *= decay_kick;
    g_voice_env[1] *= decay_snare;
    g_voice_env[2] *= decay_hat;
    g_voice_env[3] *= decay_bass;

    double flash_decay = xapp_pow(0.004, dt_sec);
    for (int32_t t = 0; t < NUM_TRACKS; t++) {
        for (int32_t s = 0; s < NUM_STEPS; s++) {
            g_step_flash[t][s] *= (float)flash_decay;
            if (g_step_flash[t][s] < 0.005f) g_step_flash[t][s] = 0.0f;
        }
    }

    double e0 = g_voice_env[0];
    double e1 = g_voice_env[1];
    double e2 = g_voice_env[2];
    double e3 = g_voice_env[3];
    double bass_cycles = 2.0 + (g_last_bass_note - 33) * 0.14;
    if (bass_cycles < 1.5) bass_cycles = 1.5;

    for (int32_t i = 0; i < SCOPE_W; i++) {
        double u = (double)i / (double)(SCOPE_W - 1);
        double env_win = 0.35 + 0.65 * xapp_sin(u * PI);
        double sample = 0.0;

        /* Idle subtle heartbeat line so scope feels powered on */
        sample += 0.045 * xapp_sin(u * TAU * 2.0 + g_anim_time * 3.1);

        /* Kick: fat low sine thump */
        if (e0 > 0.01) {
            sample += e0 * 0.58 * xapp_sin(u * TAU * (1.8 + e0 * 1.4) + g_scope_phase * 0.9);
        }
        /* Snare: crisp triangle + pseudo-noise burst */
        if (e1 > 0.01) {
            double tri = xapp_sin(u * TAU * 6.0 + g_scope_phase * 2.4);
            double n = (double)fast_noise();
            sample += e1 * (0.28 * tri + 0.32 * n);
        }
        /* Hat: tight high-freq fizz */
        if (e2 > 0.01) {
            double hf = xapp_sin(u * TAU * 26.0 + g_scope_phase * 5.0);
            sample += e2 * 0.24 * (0.6 * hf + 0.4 * (double)fast_noise());
        }
        /* Acid Bass: gritty resonant sawtooth-like wave */
        if (e3 > 0.01) {
            double p = u * bass_cycles + g_scope_phase * 0.42;
            double frac = p - xapp_floor(p);
            double saw = frac * 2.0 - 1.0;
            double res = xapp_sin(u * TAU * bass_cycles * 3.0 + g_scope_phase * 0.8);
            sample += e3 * (0.36 * saw + 0.18 * res);
        }

        sample *= env_win;
        if (sample > 1.0) sample = 1.0;
        if (sample < -1.0) sample = -1.0;

        /* Slight temporal smoothing so trace feels crisp like phosphor CRT */
        g_scope_buf[i] = g_scope_buf[i] * 0.28f + (float)sample * 0.72f;
    }
}

/* ---- Rendering ---- */
static void render_chassis(void) {
    /* Subtle dark hardware brushed vertical gradient */
    for (int32_t y = 0; y < FB_H; y++) {
        uint32_t base = 15u + (uint32_t)((y * 7) / FB_H);
        uint32_t col = rgba(base, base + 3u, base + 10u);
        if ((y & 3) == 0) col = rgba(base - 1u, base + 2u, base + 8u);
        uint32_t *row = &g_fb[y * FB_W];
        for (int32_t x = 0; x < FB_W; x++) {
            row[x] = col;
        }
    }

    /* Outer groovebox bevel frame */
    stroke_rect(0, 0, FB_W, FB_H, rgba(44, 52, 68));
    stroke_rect(1, 1, FB_W - 2, FB_H - 2, rgba(24, 29, 40));

    /* Corner hardware screws */
    put_px(3, 3, rgba(72, 82, 102)); put_px(4, 3, rgba(50, 58, 74));
    put_px(FB_W - 5, 3, rgba(72, 82, 102)); put_px(FB_W - 4, 3, rgba(50, 58, 74));
    put_px(3, FB_H - 4, rgba(72, 82, 102)); put_px(4, FB_H - 4, rgba(50, 58, 74));
    put_px(FB_W - 5, FB_H - 4, rgba(72, 82, 102)); put_px(FB_W - 4, FB_H - 4, rgba(50, 58, 74));

    /* Horizontal groove separator between top console and pad grid */
    fill_rect(6, 56, FB_W - 12, 1, rgba(9, 11, 16));
    fill_rect(6, 57, FB_W - 12, 1, rgba(36, 44, 60));
}

static void render_oscilloscope(void) {
    /* Recessed OLED scope bezel */
    fill_rect(5, 5, SCOPE_W + 6, SCOPE_H + 11, rgba(6, 9, 14));
    stroke_rect(4, 4, SCOPE_W + 8, SCOPE_H + 13, rgba(48, 58, 76));
    stroke_rect(5, 5, SCOPE_W + 6, SCOPE_H + 11, rgba(18, 28, 38));

    /* Subtle CRT green-slate screen tint */
    fill_rect(SCOPE_X, SCOPE_Y, SCOPE_W, SCOPE_H, rgba(5, 13, 19));

    /* Grid lines */
    uint32_t grid = rgba(14, 34, 46);
    uint32_t center_col = rgba(26, 58, 74);
    for (int32_t gx = SCOPE_X + 21; gx < SCOPE_X + SCOPE_W; gx += 21) {
        for (int32_t gy = SCOPE_Y; gy < SCOPE_Y + SCOPE_H; gy += 2) {
            put_px(gx, gy, grid);
        }
    }
    int32_t mid_y = SCOPE_Y + SCOPE_H / 2;
    fill_rect(SCOPE_X, mid_y, SCOPE_W, 1, center_col);
    for (int32_t gx = SCOPE_X; gx < SCOPE_X + SCOPE_W; gx += 2) {
        put_px(gx, SCOPE_Y + 9, grid);
        put_px(gx, SCOPE_Y + SCOPE_H - 10, grid);
    }

    /* Header micro label inside scope bezel */
    uint32_t wave_col = rgba(30, 232, 192);
    double max_env = 0.0;
    int32_t dom = g_last_trig_track;
    for (int32_t t = 0; t < NUM_TRACKS; t++) {
        if (g_voice_env[t] > max_env) {
            max_env = g_voice_env[t];
            dom = t;
        }
    }
    if (max_env > 0.08) {
        wave_col = mix_rgb(rgba(30, 232, 192), track_core(dom), max_env > 0.85 ? 0.85 : max_env);
    }
    draw_text(SCOPE_X + 1, 6, "SCOPE", rgba(110, 146, 168), 1);

    /* Tiny voice energy dots on top right of scope bezel */
    for (int32_t t = 0; t < NUM_TRACKS; t++) {
        int32_t lx = SCOPE_X + SCOPE_W - 22 + t * 6;
        uint32_t lc = mix_rgb(rgba(22, 30, 42), track_primary(t), g_voice_env[t]);
        fill_rect(lx, 6, 4, 4, lc);
    }

    /* Draw connected waveform with phosphor glow */
    uint32_t glow_col = scale_rgb(wave_col, 0.52);
    int32_t prev_y = mid_y;
    for (int32_t i = 0; i < SCOPE_W; i++) {
        float s = g_scope_buf[i];
        int32_t wy = mid_y - (int32_t)(s * (float)(SCOPE_H / 2 - 2));
        if (wy < SCOPE_Y + 1) wy = SCOPE_Y + 1;
        if (wy > SCOPE_Y + SCOPE_H - 2) wy = SCOPE_Y + SCOPE_H - 2;
        int32_t wx = SCOPE_X + i;
        if (i == 0) prev_y = wy;

        /* Vertical phosphor halo */
        int32_t y0 = prev_y < wy ? prev_y : wy;
        int32_t y1 = prev_y > wy ? prev_y : wy;
        draw_line_v(wx, y0 - 2, y1 + 2, glow_col, 70u);
        draw_line_v(wx, y0 - 1, y1 + 1, glow_col, 140u);
        /* Crisp bright core line */
        draw_line_v(wx, y0, y1, wave_col, 255u);
        put_px(wx, wy, mix_rgb(wave_col, rgba(255, 255, 255), 0.35));

        prev_y = wy;
    }

    /* Subtle scanline sheen over OLED */
    for (int32_t sy = SCOPE_Y + 1; sy < SCOPE_Y + SCOPE_H; sy += 2) {
        blend_rect(SCOPE_X, sy, SCOPE_W, 1, rgba(0, 0, 0), 28u);
    }
}

static void render_lcd_panel(void) {
    int32_t px = 188, py = 4, pw = 127, ph = 51;
    fill_rect(px, py, pw, ph, rgba(7, 10, 16));
    stroke_rect(px, py, pw, ph, rgba(48, 58, 76));
    stroke_rect(px + 1, py + 1, pw - 2, ph - 2, rgba(20, 27, 38));

    /* Transport status badge (clickable area!) */
    uint32_t play_bg = g_state.playing ? rgba(16, 56, 36) : rgba(54, 34, 14);
    uint32_t play_led = g_state.playing ? rgba(36, 255, 138) : rgba(255, 168, 42);
    if (g_state.playing) {
        double pulse = 0.72 + 0.28 * xapp_sin(g_anim_time * 9.0);
        play_led = scale_rgb(play_led, pulse);
    }
    fill_rect(px + 5, py + 5, 44, 12, play_bg);
    stroke_rect(px + 5, py + 5, 44, 12, g_state.playing ? rgba(32, 118, 72) : rgba(112, 72, 28));
    fill_rect(px + 8, py + 8, 6, 6, play_led);
    draw_text(px + 18, py + 8, g_state.playing ? "PLAY" : "STOP", rgba(235, 244, 250), 1);

    /* Preset badge on top-right of LCD */
    draw_text(px + 54, py + 8, "SYNTH", rgba(118, 138, 168), 1);
    fill_rect(px + 79, py + 6, 42, 10, rgba(20, 26, 38));
    const char *p_short = g_state.preset_id == 0 ? "ACID" :
                          g_state.preset_id == 1 ? "BRK" :
                          g_state.preset_id == 2 ? "ARP" : "CLR";
    draw_text(px + 84, py + 8, p_short, rgba(212, 124, 255), 1);

    /* Large crisp BPM readout */
    draw_text(px + 6, py + 22, "BPM", rgba(108, 128, 156), 1);
    draw_num_pad3(px + 6, py + 30, g_state.bpm, rgba(255, 206, 92), 2);

    /* Divider */
    fill_rect(px + 58, py + 22, 1, 22, rgba(30, 38, 52));

    /* Step counter readout */
    draw_text(px + 65, py + 22, "STEP", rgba(108, 128, 156), 1);
    draw_num_pad2(px + 65, py + 30, (int32_t)(g_state.current_step & 15u) + 1, rgba(64, 232, 255), 2);
    draw_text(px + 83, py + 35, "/16", rgba(92, 114, 142), 1);

    /* 4 voice activity LED bars on far right */
    static const char vchars[4] = { 'K', 'S', 'H', 'B' };
    for (int32_t t = 0; t < NUM_TRACKS; t++) {
        int32_t vx = px + 99 + t * 6;
        int32_t bh = (int32_t)(g_voice_env[t] * 14.0);
        fill_rect(vx, py + 22, 4, 14, rgba(16, 22, 32));
        if (bh > 0) {
            fill_rect(vx, py + 36 - bh, 4, bh, track_primary(t));
        }
        draw_char(vx, py + 39, vchars[t], g_state.muted[t] ? rgba(78, 86, 100) : rgba(154, 172, 194), 1);
    }

    /* Preset full name bottom bar inside LCD */
    draw_text(px + 6, py + 43, preset_label(g_state.preset_id), rgba(142, 162, 188), 1);
}

static void render_step_ruler(void) {
    draw_text(6, 61, "TRK/MUTE", rgba(108, 122, 146), 1);

    int32_t cur = (int32_t)(g_state.current_step & 15u);
    for (int32_t s = 0; s < NUM_STEPS; s++) {
        int32_t x = pad_x(s);
        int32_t is_beat = (s % 4) == 0;
        int32_t is_cur = (s == cur);

        if (is_cur) {
            /* Bright playhead chase cap */
            fill_rect(x, 59, PAD_W, 8, rgba(36, 74, 92));
            fill_rect(x + 1, 59, PAD_W - 2, 2, g_state.playing ? rgba(82, 248, 255) : rgba(255, 190, 64));
        } else if (is_beat) {
            fill_rect(x, 59, PAD_W, 2, rgba(140, 152, 176));
        } else {
            fill_rect(x, 60, PAD_W, 1, rgba(46, 56, 74));
        }

        uint32_t num_col = is_cur ? rgba(255, 255, 255)
                         : is_beat ? rgba(196, 206, 224)
                         : rgba(98, 112, 134);
        draw_num_pad2(x + 4, 62, s + 1, num_col, 1);
    }
}

static void render_grid(void) {
    int32_t cur = (int32_t)(g_state.current_step & 15u);
    uint32_t head_col = g_state.playing ? rgba(52, 224, 255) : rgba(255, 178, 56);

    /* Vertical playhead column glow behind pads */
    int32_t hx = pad_x(cur);
    blend_rect(hx - 1, 67, PAD_W + 2, 112, head_col, g_state.playing ? 36u : 20u);

    /* Subtle bar divider lines between steps 3|4, 7|8, 11|12 */
    for (int32_t b = 1; b < 4; b++) {
        int32_t div_x = pad_x(b * 4) - 2;
        fill_rect(div_x, 68, 1, 110, rgba(36, 44, 60));
    }

    for (int32_t t = 0; t < NUM_TRACKS; t++) {
        int32_t y = pad_y(t);
        int32_t muted = g_state.muted[t] ? 1 : 0;
        uint32_t pri = track_primary(t);
        uint32_t core = track_core(t);

        /* Left track header / mute toggle button (x = 4..39) */
        uint32_t hdr_bg = muted ? rgba(24, 22, 28) : rgba(28, 34, 46);
        if (g_hover_track == t && g_hover_mute) {
            hdr_bg = muted ? rgba(38, 32, 42) : rgba(42, 50, 66);
        }
        fill_rect(4, y, 36, PAD_H, hdr_bg);
        stroke_rect(4, y, 36, PAD_H, muted ? rgba(62, 46, 54) : rgba(58, 70, 92));
        /* Colored left accent bar */
        fill_rect(5, y + 1, 4, PAD_H - 2, muted ? scale_rgb(pri, 0.25) : pri);
        /* Top bevel highlight */
        fill_rect(9, y + 1, 30, 1, muted ? rgba(38, 36, 44) : rgba(54, 64, 84));

        /* Track label */
        uint32_t lbl_col = muted ? rgba(112, 102, 114) : rgba(232, 238, 248);
        draw_text(11, y + 6, track_label(t), lbl_col, 1);

        /* Mute LED & status text */
        if (muted) {
            fill_rect(11, y + 15, 24, 7, rgba(84, 24, 34));
            draw_text(14, y + 16, "MUTE", rgba(255, 110, 120), 1);
        } else {
            uint32_t led = mix_rgb(scale_rgb(pri, 0.55), rgba(255, 255, 255), g_voice_env[t] * 0.65);
            fill_rect(11, y + 17, 5, 4, led);
            draw_text(18, y + 16, "ON", rgba(144, 168, 184), 1);
        }

        /* 16 Step Pads */
        for (int32_t s = 0; s < NUM_STEPS; s++) {
            int32_t x = pad_x(s);
            int32_t active = g_state.steps[t][s] ? 1 : 0;
            int32_t is_cur = (s == cur);
            int32_t bar_grp = (s / 4) & 1;
            int32_t hovered = (g_hover_track == t && g_hover_step == s && !g_hover_mute);
            float flash = g_step_flash[t][s];

            if (!active) {
                /* Recessed matte hardware pad */
                uint32_t base = bar_grp ? rgba(22, 26, 36) : rgba(28, 33, 46);
                if (hovered) base = mix_rgb(base, rgba(90, 108, 140), 0.35);
                if (is_cur)  base = mix_rgb(base, head_col, 0.18);
                fill_rect(x, y, PAD_W, PAD_H, base);
                stroke_rect(x, y, PAD_W, PAD_H, is_cur ? mix_rgb(rgba(52, 64, 86), head_col, 0.55) : rgba(14, 17, 24));
                /* Tiny unlit LED slot */
                fill_rect(x + 4, y + 3, 7, 2, is_cur ? rgba(62, 86, 106) : rgba(42, 48, 64));
                /* Subtle beat-downbeat dot */
                if ((s & 3) == 0) {
                    put_px(x + PAD_W / 2, y + PAD_H - 4, rgba(64, 74, 96));
                }
            } else {
                /* Active glowing pad */
                uint32_t outer = muted ? scale_rgb(pri, 0.28) : scale_rgb(pri, 0.72);
                uint32_t inner = muted ? scale_rgb(core, 0.26) : mix_rgb(pri, core, 0.52);

                if (flash > 0.01f && !muted) {
                    outer = mix_rgb(outer, rgba(255, 255, 255), (double)flash * 0.45);
                    inner = mix_rgb(inner, rgba(255, 255, 255), (double)flash * 0.65);
                }
                if (hovered) {
                    outer = mix_rgb(outer, rgba(255, 255, 255), 0.18);
                }

                /* Pad body */
                fill_rect(x, y, PAD_W, PAD_H, outer);
                fill_rect(x + 2, y + 7, PAD_W - 4, PAD_H - 10, inner);

                /* Hardware bevel */
                fill_rect(x + 1, y + 1, PAD_W - 2, 1, mix_rgb(outer, rgba(255, 255, 255), muted ? 0.12 : 0.48));
                fill_rect(x + 1, y + PAD_H - 2, PAD_W - 2, 1, scale_rgb(outer, 0.45));
                stroke_rect(x, y, PAD_W, PAD_H, is_cur ? rgba(255, 255, 255) : scale_rgb(outer, 0.55));

                /* Bright top status LED */
                fill_rect(x + 4, y + 3, 7, 2, muted ? scale_rgb(core, 0.35) : rgba(255, 252, 240));

                /* Bass track visualizes acid note pitch height inside each active pad */
                if (t == 3) {
                    int32_t note = (int32_t)g_state.bass_notes[s];
                    int32_t norm = note - 32;
                    if (norm < 1) norm = 1;
                    if (norm > 28) norm = 28;
                    int32_t bh = 2 + (norm * 11) / 28;
                    fill_rect(x + 2, y + 7, PAD_W - 4, PAD_H - 10, muted ? rgba(36, 20, 44) : rgba(62, 18, 86));
                    fill_rect(x + 3, y + PAD_H - 3 - bh, PAD_W - 6, bh,
                              muted ? scale_rgb(core, 0.35) : mix_rgb(pri, rgba(255, 210, 250), 0.55 + flash * 0.45));
                }

                /* Playhead crisp glow aura around hit pad */
                if (is_cur && !muted) {
                    blend_rect(x - 1, y - 1, PAD_W + 2, 1, head_col, 160u);
                    blend_rect(x - 1, y + PAD_H, PAD_W + 2, 1, head_col, 160u);
                }
            }
        }
    }
}

static void render_footer(void) {
    fill_rect(4, 181, FB_W - 8, 15, rgba(10, 13, 20));
    stroke_rect(4, 181, FB_W - 8, 15, rgba(36, 44, 60));

    draw_text(9, 186, "1-4:MUTE", rgba(128, 146, 174), 1);
    draw_text(50, 186, "SPC:PLAY", rgba(128, 146, 174), 1);
    draw_text(91, 186, "</>:BPM", rgba(128, 146, 174), 1);

    /* Right side telemetry: Acid note & swing */
    draw_text(204, 186, "BASS:", rgba(154, 108, 182), 1);
    draw_midi_note(226, 186, g_last_bass_note, rgba(238, 148, 255), 1);

    draw_text(258, 186, "SW:", rgba(108, 136, 158), 1);
    draw_num_pad2(272, 186, (int32_t)g_state.swing, rgba(112, 232, 188), 1);
    draw_char(280, 186, '%', rgba(112, 232, 188), 1);

    /* Subtle master beat LED */
    int32_t on_beat = ((g_state.current_step & 3u) == 0u) && g_state.playing;
    fill_rect(298, 185, 12, 7, on_beat ? rgba(255, 188, 64) : rgba(28, 34, 48));
    stroke_rect(298, 185, 12, 7, rgba(54, 66, 86));
}

/* ---- Required xapp_abi_v1 exports ---- */
__attribute__((export_name("xapp_init")))
void xapp_init(int32_t width, int32_t height) {
    (void)width;
    (void)height;
    g_rng_state = 0x9E3779B9u;
    g_initialized = 1;
    load_preset(0);
    g_state.current_step = 0;
    g_state.playing = 1;
    g_step_accum_ms = 0.0;
    g_anim_time = 0.0;
    clear_runtime_visuals();
    fire_current_step();
}

__attribute__((export_name("xapp_reset")))
void xapp_reset(void) {
    load_preset(0);
    g_state.current_step = 0;
    g_state.playing = 1;
    g_step_accum_ms = 0.0;
    clear_runtime_visuals();
    fire_current_step();
}

__attribute__((export_name("xapp_step")))
void xapp_step(double dt_ms) {
    if (!g_initialized) {
        xapp_init(FB_W, FB_H);
    }
    if (dt_ms < 0.0) dt_ms = 0.0;
    if (dt_ms > 200.0) dt_ms = 200.0;

    g_anim_time += dt_ms / 1000.0;

    if (g_state.playing) {
        g_step_accum_ms += dt_ms;
        double dur = step_duration_ms((int32_t)(g_state.current_step & 15u));
        int32_t guard = 0;
        while (g_step_accum_ms >= dur && guard < 4) {
            g_step_accum_ms -= dur;
            g_state.current_step = (uint8_t)((g_state.current_step + 1u) & 15u);
            fire_current_step();
            dur = step_duration_ms((int32_t)(g_state.current_step & 15u));
            guard++;
        }
    }

    update_scope(dt_ms / 1000.0);
}

__attribute__((export_name("xapp_render")))
void xapp_render(void) {
    if (!g_initialized) {
        xapp_init(FB_W, FB_H);
    }
    render_chassis();
    render_oscilloscope();
    render_lcd_panel();
    render_step_ruler();
    render_grid();
    render_footer();
}

__attribute__((export_name("xapp_on_key")))
void xapp_on_key(int32_t key_code, int32_t down) {
    if (!down) return;
    switch (key_code) {
        case 49: toggle_track_mute(0); break; /* '1' */
        case 50: toggle_track_mute(1); break; /* '2' */
        case 51: toggle_track_mute(2); break; /* '3' */
        case 52: toggle_track_mute(3); break; /* '4' */
        case 32: /* Space: toggle internal transport play/stop */
            set_playing(g_state.playing ? 0 : 1);
            break;
        case 37: /* ArrowLeft: decrease BPM */
            set_bpm(g_state.bpm - 2);
            break;
        case 39: /* ArrowRight: increase BPM */
            set_bpm(g_state.bpm + 2);
            break;
        default:
            break;
    }
}

static int32_t hit_test_track(int32_t y) {
    if (y < 67 || y >= 180) return -1;
    int32_t rel = y - 68;
    int32_t t = rel / 28;
    if (t >= 0 && t < NUM_TRACKS) return t;
    return -1;
}

static int32_t hit_test_step(int32_t x) {
    if (x < 41) return -1;
    for (int32_t s = 0; s < NUM_STEPS; s++) {
        int32_t px = pad_x(s);
        if (x >= px - 1 && x < px + PAD_W + 1) {
            return s;
        }
    }
    return -1;
}

__attribute__((export_name("xapp_on_pointer")))
void xapp_on_pointer(int32_t x, int32_t y, int32_t buttons, int32_t event_type) {
    if (event_type == 3) {
        /* Wheel adjusts BPM */
        if (buttons > 0) set_bpm(g_state.bpm + 2);
        else if (buttons < 0) set_bpm(g_state.bpm - 2);
        return;
    }

    int32_t ht = hit_test_track(y);
    int32_t hs = hit_test_step(x);
    g_hover_track = ht;
    g_hover_mute = (ht >= 0 && x >= 0 && x < 40) ? 1 : 0;
    g_hover_step = (ht >= 0 && x >= 40) ? hs : -1;

    if (event_type == 1) {
        /* Clicking PLAY/STOP badge inside LCD panel */
        if (x >= 191 && x <= 238 && y >= 7 && y <= 22) {
            set_playing(g_state.playing ? 0 : 1);
            return;
        }

        if (ht >= 0) {
            if (x < 40) {
                toggle_track_mute(ht);
            } else if (hs >= 0) {
                int32_t next = g_state.steps[ht][hs] ? 0 : 1;
                g_state.steps[ht][hs] = (uint8_t)next;
                if (next) {
                    trigger_track_voice(ht, hs, 1);
                }
            }
        }
    }
}

__attribute__((export_name("xapp_get_framebuffer_ptr")))
int32_t xapp_get_framebuffer_ptr(void) {
    return (int32_t)(uintptr_t)g_fb;
}

__attribute__((export_name("xapp_get_framebuffer_width")))
int32_t xapp_get_framebuffer_width(void) {
    return FB_W;
}

__attribute__((export_name("xapp_get_framebuffer_height")))
int32_t xapp_get_framebuffer_height(void) {
    return FB_H;
}

__attribute__((export_name("xapp_get_state_ptr")))
int32_t xapp_get_state_ptr(void) {
    return (int32_t)(uintptr_t)&g_state;
}

__attribute__((export_name("xapp_get_state_size")))
int32_t xapp_get_state_size(void) {
    return (int32_t)sizeof(SynthState);
}

__attribute__((export_name("xapp_load_state")))
void xapp_load_state(int32_t ptr, int32_t len) {
    if (ptr == 0 || len < (int32_t)sizeof(SynthState)) {
        if (g_state.magic != SYNTH_MAGIC || g_state.version != SYNTH_VERSION) {
            xapp_reset();
        }
        return;
    }

    const SynthState *src = (const SynthState *)(uintptr_t)ptr;
    if (src->magic != SYNTH_MAGIC || src->version != SYNTH_VERSION) {
        if (g_state.magic != SYNTH_MAGIC || g_state.version != SYNTH_VERSION) {
            xapp_reset();
        }
        return;
    }

    SynthState tmp;
    tmp.magic = src->magic;
    tmp.version = src->version;
    for (int32_t t = 0; t < NUM_TRACKS; t++) {
        for (int32_t s = 0; s < NUM_STEPS; s++) {
            tmp.steps[t][s] = src->steps[t][s] ? 1u : 0u;
        }
        tmp.muted[t] = src->muted[t] ? 1u : 0u;
    }
    for (int32_t s = 0; s < NUM_STEPS; s++) {
        uint8_t n = src->bass_notes[s];
        if (n < 24u) n = 24u;
        if (n > 84u) n = 84u;
        tmp.bass_notes[s] = n;
    }
    tmp.playing = src->playing ? 1u : 0u;
    tmp.current_step = (uint8_t)(src->current_step & 15u);
    tmp.preset_id = src->preset_id <= 3u ? src->preset_id : 0u;
    tmp.swing = src->swing <= 50u ? src->swing : 0u;
    int32_t bpm = src->bpm;
    if (bpm < 60) bpm = 60;
    if (bpm > 200) bpm = 200;
    tmp.bpm = bpm;
    tmp.reserved = 0u;

    g_state = tmp;
    g_initialized = 1;
    g_step_accum_ms = 0.0;
    g_last_bass_note = (int32_t)g_state.bass_notes[g_state.current_step & 15u];
}
