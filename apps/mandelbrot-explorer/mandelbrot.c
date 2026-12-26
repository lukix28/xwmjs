#include <stdint.h>

/* xapp_abi_v1 math imports */
extern double xapp_log(double x);
extern double xapp_cos(double x);
extern double xapp_sin(double x);

#define FB_MAX_W      320
#define FB_MAX_H      240
#define FB_PIXELS     (FB_MAX_W * FB_MAX_H)
#define STATE_MAGIC   0x584D4E44u /* "XMND" */
#define STATE_VERSION 1u

#define MIN_ZOOM      0.35
#define MAX_ZOOM      1.0e13
#define MIN_ITER      16
#define MAX_ITER      1024
#define BAILOUT_SQ    256.0
#define INV_LOG2      1.44269504088896340736
#define TWO_PI        6.28318530717958647692
#define BASE_SPAN_Y   2.6

/* Contiguous serializable state struct (64 bytes, 8-byte aligned) */
typedef struct {
    uint32_t magic;
    uint32_t version;
    double   center_x;
    double   center_y;
    double   zoom;
    double   julia_cr;
    double   julia_ci;
    int32_t  mode;      /* 0 = Mandelbrot, 1 = Julia */
    int32_t  palette;   /* 0..3 */
    int32_t  max_iter;  /* MIN_ITER..MAX_ITER */
    int32_t  reserved;
} MandelbrotState;

/* Static memory pools — zero heap allocations */
static uint8_t         g_fb[FB_PIXELS * 4];
static MandelbrotState g_state;
static int32_t         g_fb_w = FB_MAX_W;
static int32_t         g_fb_h = FB_MAX_H;
static int32_t         g_dirty = 1;
static int32_t         g_initialized = 0;

/* Pointer / drag state */
static int32_t g_dragging = 0;
static int32_t g_drag_moved = 0;
static int32_t g_down_x = 0;
static int32_t g_down_y = 0;
static int32_t g_down_buttons = 0;
static double  g_down_cx = 0.0;
static double  g_down_cy = 0.0;

/* Keyboard held flags (for smooth continuous pan/zoom in xapp_step) */
static int32_t g_key_left = 0;
static int32_t g_key_right = 0;
static int32_t g_key_up = 0;
static int32_t g_key_down = 0;
static int32_t g_key_zoom_in = 0;
static int32_t g_key_zoom_out = 0;

/* Optional Julia animation (off by default to keep idle CPU near zero) */
static int32_t g_animate = 0;
static double  g_anim_phase = 0.0;

static inline double clamp_d(double v, double lo, double hi) {
    if (v < lo) return lo;
    if (v > hi) return hi;
    return v;
}

static inline int32_t clamp_i(int32_t v, int32_t lo, int32_t hi) {
    if (v < lo) return lo;
    if (v > hi) return hi;
    return v;
}

static inline int is_finite_d(double v) {
    return (v == v) && (v > -1.0e100) && (v < 1.0e100);
}

static inline uint8_t to_u8(double v) {
    if (v <= 0.0) return 0u;
    if (v >= 1.0) return 255u;
    return (uint8_t)(v * 255.0 + 0.5);
}

static void apply_preset_internal(int32_t preset) {
    switch (preset) {
        case 1: /* Seahorse Valley */
            g_state.mode = 0;
            g_state.center_x = -0.743643887037151;
            g_state.center_y = 0.131825904205330;
            g_state.zoom = 180.0;
            g_state.max_iter = 256;
            break;
        case 2: /* Elephant Valley */
            g_state.mode = 0;
            g_state.center_x = 0.2788;
            g_state.center_y = 0.0090;
            g_state.zoom = 140.0;
            g_state.max_iter = 256;
            break;
        case 3: /* Julia Spiral */
            g_state.mode = 1;
            g_state.center_x = 0.0;
            g_state.center_y = 0.0;
            g_state.zoom = 1.05;
            g_state.julia_cr = -0.7269;
            g_state.julia_ci = 0.1889;
            g_state.max_iter = 256;
            break;
        case 0: /* Overview */
        default:
            g_state.mode = 0;
            g_state.center_x = -0.5;
            g_state.center_y = 0.0;
            g_state.zoom = 1.0;
            g_state.julia_cr = -0.7269;
            g_state.julia_ci = 0.1889;
            g_state.max_iter = 256;
            break;
    }
    g_dirty = 1;
}

static void reset_state_defaults(void) {
    g_state.magic = STATE_MAGIC;
    g_state.version = STATE_VERSION;
    g_state.palette = 0;
    g_state.reserved = 0;
    apply_preset_internal(0);
    g_dragging = 0;
    g_drag_moved = 0;
    g_down_buttons = 0;
    g_key_left = 0;
    g_key_right = 0;
    g_key_up = 0;
    g_key_down = 0;
    g_key_zoom_in = 0;
    g_key_zoom_out = 0;
    g_animate = 0;
    g_anim_phase = 0.0;
    g_dirty = 1;
}

static void zoom_at_pixel(int32_t px, int32_t py, double factor) {
    double old_scale = BASE_SPAN_Y / (g_state.zoom * (double)g_fb_h);
    double dx = (double)px - 0.5 * (double)g_fb_w + 0.5;
    double dy = (double)py - 0.5 * (double)g_fb_h + 0.5;
    double target_re = g_state.center_x + dx * old_scale;
    double target_im = g_state.center_y + dy * old_scale;
    double new_zoom = clamp_d(g_state.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    double new_scale = BASE_SPAN_Y / (new_zoom * (double)g_fb_h);
    g_state.zoom = new_zoom;
    g_state.center_x = target_re - dx * new_scale;
    g_state.center_y = target_im - dy * new_scale;
    g_dirty = 1;
}

/* Multi-stop smooth cosine-interpolated palettes (0..3) */
typedef struct {
    double pos;
    double r;
    double g;
    double b;
} ColorStop;

static void sample_ramp(const ColorStop* stops, int count, double t,
                        double* out_r, double* out_g, double* out_b) {
    /* Wrap t cleanly to [0, 1) */
    int64_t wrap = (int64_t)t;
    if (t < 0.0) wrap -= 1;
    t = t - (double)wrap;
    if (t < 0.0) t += 1.0;
    if (t >= 1.0) t = 0.0;

    int i = 0;
    while (i + 1 < count && t > stops[i + 1].pos) {
        i++;
    }
    int j = (i + 1 < count) ? (i + 1) : 0;
    double p0 = stops[i].pos;
    double p1 = (j > i) ? stops[j].pos : 1.0;
    double span = p1 - p0;
    double u = (span > 1e-9) ? (t - p0) / span : 0.0;
    /* Cosine ease for silky C1 transitions */
    double f = 0.5 - 0.5 * xapp_cos(u * 3.14159265358979323846);
    *out_r = stops[i].r + (stops[j].r - stops[i].r) * f;
    *out_g = stops[i].g + (stops[j].g - stops[i].g) * f;
    *out_b = stops[i].b + (stops[j].b - stops[i].b) * f;
}

static void shade_escape(double smooth, int32_t palette, uint8_t* r, uint8_t* g, uint8_t* b) {
    /* Cyclic color stops */
    static const ColorStop cosmic[6] = {
        { 0.00, 0.02, 0.04, 0.16 },
        { 0.18, 0.05, 0.22, 0.62 },
        { 0.42, 0.08, 0.72, 0.94 },
        { 0.62, 0.96, 0.99, 1.00 },
        { 0.78, 1.00, 0.74, 0.16 },
        { 0.92, 0.36, 0.16, 0.06 }
    };
    static const ColorStop magma[5] = {
        { 0.00, 0.05, 0.01, 0.03 },
        { 0.24, 0.42, 0.03, 0.12 },
        { 0.50, 0.89, 0.22, 0.05 },
        { 0.76, 1.00, 0.68, 0.10 },
        { 0.90, 1.00, 0.96, 0.78 }
    };
    static const ColorStop synthwave[5] = {
        { 0.00, 0.06, 0.02, 0.18 },
        { 0.25, 0.48, 0.08, 0.72 },
        { 0.50, 0.98, 0.16, 0.66 },
        { 0.75, 0.10, 0.92, 0.98 },
        { 0.92, 0.92, 0.96, 1.00 }
    };
    static const ColorStop aurora[5] = {
        { 0.00, 0.01, 0.06, 0.09 },
        { 0.24, 0.03, 0.34, 0.36 },
        { 0.50, 0.08, 0.82, 0.54 },
        { 0.76, 0.56, 1.00, 0.76 },
        { 0.92, 0.18, 0.52, 0.92 }
    };

    double t = smooth * 0.036;
    double cr = 0.0, cg = 0.0, cb = 0.0;

    switch (palette) {
        case 1:
            sample_ramp(magma, 5, t, &cr, &cg, &cb);
            break;
        case 2:
            sample_ramp(synthwave, 5, t, &cr, &cg, &cb);
            break;
        case 3:
            sample_ramp(aurora, 5, t, &cr, &cg, &cb);
            break;
        case 0:
        default:
            sample_ramp(cosmic, 6, t, &cr, &cg, &cb);
            break;
    }

    /* Subtle harmonic sheen using xapp_sin for crisp contour depth */
    double sheen = 0.90 + 0.10 * xapp_sin(smooth * 0.42);
    *r = to_u8(cr * sheen);
    *g = to_u8(cg * sheen);
    *b = to_u8(cb * sheen);
}

static void render_fractal(void) {
    const int32_t w = g_fb_w;
    const int32_t h = g_fb_h;
    const int32_t max_iter = clamp_i(g_state.max_iter, MIN_ITER, MAX_ITER);
    const int32_t mode = g_state.mode ? 1 : 0;
    const int32_t palette = g_state.palette & 3;
    const double scale = BASE_SPAN_Y / (g_state.zoom * (double)h);
    const double half_w = 0.5 * (double)w - 0.5;
    const double half_h = 0.5 * (double)h - 0.5;
    const double jcr = g_state.julia_cr;
    const double jci = g_state.julia_ci;

    /* Tinted velvet interior per palette */
    uint8_t ir = 2, ig = 4, ib = 12;
    if (palette == 1) { ir = 10; ig = 2; ib = 4; }
    else if (palette == 2) { ir = 8; ig = 2; ib = 18; }
    else if (palette == 3) { ir = 2; ig = 8; ib = 8; }

    uint8_t* dst = g_fb;
    for (int32_t py = 0; py < h; py++) {
        double y0 = g_state.center_y + ((double)py - half_h) * scale;
        for (int32_t px = 0; px < w; px++) {
            double x0 = g_state.center_x + ((double)px - half_w) * scale;
            double zr, zi, cr, ci;
            int32_t iter = 0;
            int in_set = 0;

            if (mode == 0) {
                cr = x0;
                ci = y0;
                /* Exact cardioid and period-2 bulb early rejection */
                double xm = cr - 0.25;
                double q = xm * xm + ci * ci;
                if (q * (q + xm) <= 0.25 * ci * ci) {
                    in_set = 1;
                } else {
                    double xp = cr + 1.0;
                    if (xp * xp + ci * ci <= 0.0625) {
                        in_set = 1;
                    }
                }
                zr = 0.0;
                zi = 0.0;
            } else {
                zr = x0;
                zi = y0;
                cr = jcr;
                ci = jci;
            }

            if (!in_set) {
                double zr2 = zr * zr;
                double zi2 = zi * zi;
                while (zr2 + zi2 <= BAILOUT_SQ && iter < max_iter) {
                    zi = 2.0 * zr * zi + ci;
                    zr = zr2 - zi2 + cr;
                    zr2 = zr * zr;
                    zi2 = zi * zi;
                    iter++;
                }

                if (iter < max_iter) {
                    double log_zn = xapp_log(zr2 + zi2) * 0.5;
                    double nu = xapp_log(log_zn * INV_LOG2) * INV_LOG2;
                    double smooth = (double)iter + 1.0 - nu;
                    if (smooth < 0.0) smooth = 0.0;
                    shade_escape(smooth, palette, &dst[0], &dst[1], &dst[2]);
                } else {
                    in_set = 1;
                }
            }

            if (in_set) {
                dst[0] = ir;
                dst[1] = ig;
                dst[2] = ib;
            }
            dst[3] = 255u;
            dst += 4;
        }
    }

    g_dirty = 0;
}

/* ==================== Required xapp_abi_v1 Exports ==================== */

__attribute__((export_name("xapp_init")))
void xapp_init(int32_t width, int32_t height) {
    if (width >= 64 && width <= FB_MAX_W && height >= 64 && height <= FB_MAX_H) {
        g_fb_w = width;
        g_fb_h = height;
    } else {
        g_fb_w = FB_MAX_W;
        g_fb_h = FB_MAX_H;
    }
    reset_state_defaults();
    g_initialized = 1;
    render_fractal();
}

__attribute__((export_name("xapp_reset")))
void xapp_reset(void) {
    reset_state_defaults();
}

__attribute__((export_name("xapp_step")))
void xapp_step(double dt_ms) {
    if (!g_initialized) return;
    double dt = clamp_d(dt_ms * 0.001, 0.0, 0.1);
    if (dt <= 0.0) return;

    double pan_x = (double)(g_key_right - g_key_left);
    double pan_y = (double)(g_key_down - g_key_up);
    if (pan_x != 0.0 || pan_y != 0.0) {
        double span_y = BASE_SPAN_Y / g_state.zoom;
        double move = span_y * 0.65 * dt;
        g_state.center_x += pan_x * move;
        g_state.center_y += pan_y * move;
        g_dirty = 1;
    }

    if (g_key_zoom_in && !g_key_zoom_out) {
        double next = clamp_d(g_state.zoom * (1.0 + 1.25 * dt), MIN_ZOOM, MAX_ZOOM);
        if (next != g_state.zoom) {
            g_state.zoom = next;
            g_dirty = 1;
        }
    } else if (g_key_zoom_out && !g_key_zoom_in) {
        double factor = clamp_d(1.0 - 0.70 * dt, 0.4, 1.0);
        double next = clamp_d(g_state.zoom * factor, MIN_ZOOM, MAX_ZOOM);
        if (next != g_state.zoom) {
            g_state.zoom = next;
            g_dirty = 1;
        }
    }

    if (g_animate && g_state.mode == 1) {
        g_anim_phase += dt * 0.42;
        if (g_anim_phase > TWO_PI) g_anim_phase -= TWO_PI;
        /* Classic Cardioid-boundary Julia orbit */
        g_state.julia_cr = 0.7885 * xapp_cos(g_anim_phase);
        g_state.julia_ci = 0.7885 * xapp_sin(g_anim_phase);
        g_dirty = 1;
    }
}

__attribute__((export_name("xapp_render")))
void xapp_render(void) {
    if (!g_initialized) {
        xapp_init(FB_MAX_W, FB_MAX_H);
        return;
    }
    if (g_dirty) {
        render_fractal();
    }
}

__attribute__((export_name("xapp_on_key")))
void xapp_on_key(int32_t key_code, int32_t down) {
    int32_t is_down = down ? 1 : 0;
    double step = (BASE_SPAN_Y / g_state.zoom) * 0.08;

    switch (key_code) {
        case 37: /* ArrowLeft */
            if (is_down && !g_key_left) {
                g_state.center_x -= step;
                g_dirty = 1;
            }
            g_key_left = is_down;
            break;
        case 39: /* ArrowRight */
            if (is_down && !g_key_right) {
                g_state.center_x += step;
                g_dirty = 1;
            }
            g_key_right = is_down;
            break;
        case 38: /* ArrowUp */
            if (is_down && !g_key_up) {
                g_state.center_y -= step;
                g_dirty = 1;
            }
            g_key_up = is_down;
            break;
        case 40: /* ArrowDown */
            if (is_down && !g_key_down) {
                g_state.center_y += step;
                g_dirty = 1;
            }
            g_key_down = is_down;
            break;
        case 187: /* '=' / '+' */
        case 61:  /* Firefox '=' */
        case 107: /* NumpadAdd */
        case 43:  /* ASCII '+' */
        case 90:  /* 'Z' */
            if (is_down && !g_key_zoom_in) {
                g_state.zoom = clamp_d(g_state.zoom * 1.25, MIN_ZOOM, MAX_ZOOM);
                g_dirty = 1;
            }
            g_key_zoom_in = is_down;
            break;
        case 189: /* '-' */
        case 173: /* Firefox '-' */
        case 109: /* NumpadSubtract */
        case 45:  /* ASCII '-' */
        case 88:  /* 'X' */
            if (is_down && !g_key_zoom_out) {
                g_state.zoom = clamp_d(g_state.zoom * 0.8, MIN_ZOOM, MAX_ZOOM);
                g_dirty = 1;
            }
            g_key_zoom_out = is_down;
            break;
        case 80: /* 'P' */
        case 67: /* 'C' */
            if (is_down) {
                g_state.palette = (g_state.palette + 1) & 3;
                g_dirty = 1;
            }
            break;
        case 74: /* 'J' */
            if (is_down) {
                g_state.mode = g_state.mode ? 0 : 1;
                g_dirty = 1;
            }
            break;
        default:
            break;
    }
}

__attribute__((export_name("xapp_on_pointer")))
void xapp_on_pointer(int32_t x, int32_t y, int32_t buttons, int32_t event_type) {
    if (event_type == 1) {
        /* Pointer down */
        g_dragging = 1;
        g_drag_moved = 0;
        g_down_x = x;
        g_down_y = y;
        g_down_buttons = buttons;
        g_down_cx = g_state.center_x;
        g_down_cy = g_state.center_y;
    } else if (event_type == 0) {
        /* Pointer move */
        if (g_dragging) {
            int32_t dx = x - g_down_x;
            int32_t dy = y - g_down_y;
            if (!g_drag_moved && (dx * dx + dy * dy > 9)) {
                g_drag_moved = 1;
            }
            if (g_drag_moved) {
                double scale = BASE_SPAN_Y / (g_state.zoom * (double)g_fb_h);
                g_state.center_x = g_down_cx - (double)dx * scale;
                g_state.center_y = g_down_cy - (double)dy * scale;
                g_dirty = 1;
            }
        }
    } else if (event_type == 2) {
        /* Pointer up */
        if (g_dragging) {
            if (!g_drag_moved) {
                if (g_down_buttons & 2) {
                    zoom_at_pixel(x, y, 0.5);
                } else {
                    zoom_at_pixel(x, y, 2.0);
                }
            }
            g_dragging = 0;
            g_drag_moved = 0;
            g_down_buttons = 0;
        }
    } else if (event_type == 3) {
        /* Wheel zoom centered on cursor */
        if (buttons > 0) {
            zoom_at_pixel(x, y, 1.25);
        } else if (buttons < 0) {
            zoom_at_pixel(x, y, 0.8);
        }
    }
}

__attribute__((export_name("xapp_get_framebuffer_ptr")))
int32_t xapp_get_framebuffer_ptr(void) {
    return (int32_t)(uintptr_t)g_fb;
}

__attribute__((export_name("xapp_get_framebuffer_width")))
int32_t xapp_get_framebuffer_width(void) {
    return g_fb_w;
}

__attribute__((export_name("xapp_get_framebuffer_height")))
int32_t xapp_get_framebuffer_height(void) {
    return g_fb_h;
}

__attribute__((export_name("xapp_get_state_ptr")))
int32_t xapp_get_state_ptr(void) {
    return (int32_t)(uintptr_t)&g_state;
}

__attribute__((export_name("xapp_get_state_size")))
int32_t xapp_get_state_size(void) {
    return (int32_t)sizeof(MandelbrotState);
}

__attribute__((export_name("xapp_load_state")))
void xapp_load_state(int32_t ptr, int32_t len) {
    if (ptr == 0 || len != (int32_t)sizeof(MandelbrotState)) {
        return;
    }

    const uint8_t* src = (const uint8_t*)(uintptr_t)ptr;
    MandelbrotState tmp;
    uint8_t* dst = (uint8_t*)&tmp;
    for (int32_t i = 0; i < (int32_t)sizeof(MandelbrotState); i++) {
        dst[i] = src[i];
    }

    if (tmp.magic != STATE_MAGIC || tmp.version != STATE_VERSION) {
        return;
    }
    if (!is_finite_d(tmp.center_x) || !is_finite_d(tmp.center_y) ||
        !is_finite_d(tmp.zoom) || tmp.zoom <= 0.0 ||
        !is_finite_d(tmp.julia_cr) || !is_finite_d(tmp.julia_ci)) {
        return;
    }

    tmp.center_x = clamp_d(tmp.center_x, -10.0, 10.0);
    tmp.center_y = clamp_d(tmp.center_y, -10.0, 10.0);
    tmp.zoom = clamp_d(tmp.zoom, MIN_ZOOM, MAX_ZOOM);
    tmp.julia_cr = clamp_d(tmp.julia_cr, -4.0, 4.0);
    tmp.julia_ci = clamp_d(tmp.julia_ci, -4.0, 4.0);
    tmp.mode = tmp.mode ? 1 : 0;
    tmp.palette = clamp_i(tmp.palette, 0, 3);
    tmp.max_iter = clamp_i(tmp.max_iter, MIN_ITER, MAX_ITER);
    tmp.reserved = 0;

    g_state = tmp;
    g_dragging = 0;
    g_drag_moved = 0;
    g_down_buttons = 0;
    g_dirty = 1;
}

/* ==================== App-Specific Exported Controls ==================== */

__attribute__((export_name("set_mode")))
void set_mode(int32_t mode) {
    int32_t next = mode ? 1 : 0;
    if (next != g_state.mode) {
        g_state.mode = next;
        g_dirty = 1;
    }
}

__attribute__((export_name("set_palette")))
void set_palette(int32_t palette) {
    int32_t next = clamp_i(palette, 0, 3);
    if (next != g_state.palette) {
        g_state.palette = next;
        g_dirty = 1;
    }
}

__attribute__((export_name("set_max_iter")))
void set_max_iter(int32_t max_iter) {
    int32_t next = clamp_i(max_iter, MIN_ITER, MAX_ITER);
    if (next != g_state.max_iter) {
        g_state.max_iter = next;
        g_dirty = 1;
    }
}

__attribute__((export_name("set_julia_c")))
void set_julia_c(double cr, double ci) {
    if (!is_finite_d(cr) || !is_finite_d(ci)) return;
    g_state.julia_cr = clamp_d(cr, -4.0, 4.0);
    g_state.julia_ci = clamp_d(ci, -4.0, 4.0);
    g_dirty = 1;
}

__attribute__((export_name("zoom_preset")))
void zoom_preset(int32_t preset) {
    apply_preset_internal(preset);
}

__attribute__((export_name("set_animate")))
void set_animate(int32_t enabled) {
    g_animate = enabled ? 1 : 0;
}

__attribute__((export_name("get_zoom")))
double get_zoom(void) {
    return g_state.zoom;
}

__attribute__((export_name("get_mode")))
int32_t get_mode(void) {
    return g_state.mode;
}

__attribute__((export_name("get_palette")))
int32_t get_palette(void) {
    return g_state.palette;
}

__attribute__((export_name("get_max_iter")))
int32_t get_max_iter(void) {
    return g_state.max_iter;
}
