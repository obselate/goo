/* Minimal native call doubles; tests compile the actual pinned SDL handlers. */
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
typedef uint32_t Uint32;
typedef struct { int x, y; } SDL_Point;
typedef int SDL_HitTestResult;
typedef struct SDL_Window SDL_Window;
struct SDL_Window {
    unsigned id, flags;
    SDL_HitTestResult (*hit_test)(SDL_Window *, const SDL_Point *, void *);
    void *hit_test_data;
    void *internal;
};
struct xdg_surface { int unused; };
typedef struct {
    SDL_Window *sdlwindow;
    int hit_test_result, shell_surface_type, shell_surface_status;
    Uint32 toplevel_constraints;
    bool resizing, pending_config_ack, suspended, goo_vulkan_frame;
    bool has_been_shown, show_hide_sync_required;
    struct { struct { unsigned serial; struct { void *xdg_toplevel; } toplevel; } xdg; } shell_surface;
} SDL_WindowData;
typedef struct {
    struct {
        bool locked_pointer;
        SDL_WindowData *focus;
        SDL_Point last_motion;
    } pointer;
    void *wl_seat;
} SDL_WaylandSeat;
enum { SDL_HITTEST_NORMAL, SDL_HITTEST_DRAGGABLE, SDL_HITTEST_RESIZE_TOPLEFT,
    SDL_HITTEST_RESIZE_TOP, SDL_HITTEST_RESIZE_TOPRIGHT, SDL_HITTEST_RESIZE_RIGHT,
    SDL_HITTEST_RESIZE_BOTTOMRIGHT, SDL_HITTEST_RESIZE_BOTTOM,
    SDL_HITTEST_RESIZE_BOTTOMLEFT, SDL_HITTEST_RESIZE_LEFT };
enum { WAYLAND_TOPLEVEL_CONSTRAINED_LEFT = 1, WAYLAND_TOPLEVEL_CONSTRAINED_RIGHT = 2,
    WAYLAND_TOPLEVEL_CONSTRAINED_TOP = 4, WAYLAND_TOPLEVEL_CONSTRAINED_BOTTOM = 8 };
enum { XDG_TOPLEVEL_RESIZE_EDGE_TOP_LEFT, XDG_TOPLEVEL_RESIZE_EDGE_TOP,
    XDG_TOPLEVEL_RESIZE_EDGE_TOP_RIGHT, XDG_TOPLEVEL_RESIZE_EDGE_RIGHT,
    XDG_TOPLEVEL_RESIZE_EDGE_BOTTOM_RIGHT, XDG_TOPLEVEL_RESIZE_EDGE_BOTTOM,
    XDG_TOPLEVEL_RESIZE_EDGE_BOTTOM_LEFT, XDG_TOPLEVEL_RESIZE_EDGE_LEFT };
enum { SDL_WINDOW_RESIZABLE = 1, SDL_WINDOW_MAXIMIZED = 2, SDL_WINDOW_FULLSCREEN = 4,
    SDL_WINDOW_MOUSE_CAPTURE = 8,
    WAYLAND_SHELL_SURFACE_TYPE_XDG_TOPLEVEL = 10,
    WAYLAND_SHELL_SURFACE_STATUS_WAITING_FOR_CONFIGURE = 11,
    WAYLAND_SHELL_SURFACE_STATUS_WAITING_FOR_FRAME = 12, SDL_EVENT_WINDOW_EXPOSED = 13,
    WAYLAND_SHELL_SURFACE_STATUS_SHOWN = 14,
    WAYLAND_SHELL_SURFACE_TYPE_CUSTOM = 15 };
static int moves, resizes, exposes, geometries, acks;
static SDL_HitTestResult pointer_hit = SDL_HITTEST_DRAGGABLE;
static SDL_HitTestResult hit_test(SDL_Window *w, const SDL_Point *point, void *data)
{
    (void)w;
    (void)point;
    (void)data;
    return pointer_hit;
}
static void Wayland_SeatUpdatePointerCursor(SDL_WaylandSeat *seat) { (void)seat; }
static bool nonblocking_first_show, configure_pending;
static unsigned SDL_GetWindowProperties(SDL_Window *window) { return window->id; }
static bool SDL_GetBooleanProperty(unsigned properties, const char *name, bool fallback) {
    (void)fallback;
    assert(properties != 0 && strcmp(name, "Goo.Wayland.NonblockingFirstShow.1") == 0);
    return nonblocking_first_show;
}
static bool SDL_SetBooleanProperty(unsigned properties, const char *name, bool value) {
    assert(properties != 0 && strcmp(name, "Goo.Wayland.InitialConfigurePending.1") == 0);
    configure_pending = value;
    return true;
}
static void xdg_toplevel_move(void *w, void *s, unsigned serial) { (void)w; (void)s; (void)serial; ++moves; }
static void xdg_toplevel_resize(void *w, void *s, unsigned serial, unsigned edge) { (void)w; (void)s; (void)serial; (void)edge; ++resizes; }
static void ConfigureWindowGeometry(SDL_Window *w) { (void)w; ++geometries; }
static void xdg_surface_ack_configure(struct xdg_surface *s, unsigned serial) { (void)s; (void)serial; ++acks; }
static void SDL_SendWindowEvent(SDL_Window *w, int event, int x, int y) { (void)w; (void)x; (void)y; assert(event == SDL_EVENT_WINDOW_EXPOSED); ++exposes; }

/* PATCHED_HANDLERS */

int main(void)
{
    SDL_Window window = { .id = 1, .flags = SDL_WINDOW_RESIZABLE, .hit_test = hit_test };
    SDL_WindowData data = { .sdlwindow = &window, .hit_test_result = SDL_HITTEST_DRAGGABLE,
        .shell_surface_type = WAYLAND_SHELL_SURFACE_TYPE_XDG_TOPLEVEL };
    data.shell_surface.xdg.toplevel.xdg_toplevel = &window;
    window.internal = &data;
    for (int state = 0; state < 8; ++state) {
        nonblocking_first_show = (state & 1) != 0;
        data.has_been_shown = (state & 2) != 0;
        data.show_hide_sync_required = (state & 4) != 0;
        assert(Wayland_CanDeferFirstShow(&window) == (state == 1));
    }
    nonblocking_first_show = false;
    data.has_been_shown = false;
    data.show_hide_sync_required = false;

    SDL_WaylandSeat seat = { .pointer.focus = &data, .pointer.last_motion = { 100, 20 } };
    assert(Wayland_ProcessHitTest(&seat, 1));
    assert(moves == 1);
    pointer_hit = SDL_HITTEST_NORMAL;
    assert(!Wayland_ProcessHitTest(&seat, 2));
    assert(moves == 1);

    for (int edge = SDL_HITTEST_RESIZE_TOPLEFT; edge <= SDL_HITTEST_RESIZE_LEFT; ++edge) {
        pointer_hit = edge;
        assert(Wayland_ProcessHitTest(&seat, (Uint32)(10 + edge)));
    }
    assert(resizes == 8);
    data.toplevel_constraints = WAYLAND_TOPLEVEL_CONSTRAINED_LEFT;
    assert(!Wayland_ProcessHitTest(&seat, 30));
    assert(data.hit_test_result == SDL_HITTEST_NORMAL && resizes == 8);
    data.toplevel_constraints = 0;
    assert(Wayland_ProcessHitTest(&seat, 31));
    assert(data.hit_test_result == SDL_HITTEST_RESIZE_LEFT && resizes == 9);
    seat.pointer.locked_pointer = true;
    assert(!Wayland_ProcessHitTest(&seat, 32));
    assert(resizes == 9);

    struct xdg_surface surface = {0};
    data.resizing = true;
    handle_xdg_surface_configure(&data, &surface, 100);
    assert(exposes == 1 && data.pending_config_ack && acks == 0);
    handle_xdg_surface_configure(&data, &surface, 101);
    assert(exposes == 1 && data.shell_surface.xdg.serial == 101);
    data.pending_config_ack = false;
    handle_xdg_surface_configure(&data, &surface, 102);
    assert(exposes == 2);
    data.resizing = false;
    handle_xdg_surface_configure(&data, &surface, 103);
    assert(!data.pending_config_ack && acks == 1 && geometries == 1);
    data.shell_surface_status = WAYLAND_SHELL_SURFACE_STATUS_WAITING_FOR_CONFIGURE;
    nonblocking_first_show = true;
    configure_pending = true;
    handle_xdg_surface_configure(&data, &surface, 104);
    assert(!configure_pending && acks == 2 && exposes == 3);
    data.shell_surface_status = WAYLAND_SHELL_SURFACE_STATUS_WAITING_FOR_CONFIGURE;
    nonblocking_first_show = false;
    configure_pending = true;
    handle_xdg_surface_configure(&data, &surface, 105);
    assert(!configure_pending && acks == 3);

    const int previous_exposes = exposes, previous_acks = acks, previous_geometries = geometries;
    data.goo_vulkan_frame = true;
    data.shell_surface_status = WAYLAND_SHELL_SURFACE_STATUS_SHOWN;
    handle_xdg_surface_configure(&data, &surface, 106);
    assert(data.pending_config_ack && data.shell_surface.xdg.serial == 106);
    assert(exposes == previous_exposes + 1 && geometries == previous_geometries + 1 && acks == previous_acks);
    data.resizing = true;
    handle_xdg_surface_configure(&data, &surface, 107);
    assert(data.pending_config_ack && data.shell_surface.xdg.serial == 107);
    assert(exposes == previous_exposes + 1 && geometries == previous_geometries + 2 && acks == previous_acks);
    data.pending_config_ack = false;
    data.suspended = true;
    handle_xdg_surface_configure(&data, &surface, 108);
    assert(data.pending_config_ack && data.shell_surface.xdg.serial == 108);
    assert(exposes == previous_exposes + 1 && geometries == previous_geometries + 3 && acks == previous_acks);
    puts("SDL Wayland hit-test and resize regression checks passed");
}
