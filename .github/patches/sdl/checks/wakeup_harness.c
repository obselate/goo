#include <assert.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define SDL_MAX_SINT64 INT64_MAX
#define SDL_GETEVENT 0
#define SDL_PEEKEVENT 1
#define SDL_EVENT_FIRST 0
#define SDL_EVENT_LAST 65535
#define SDL_min(a, b) ((a) < (b) ? (a) : (b))
typedef int64_t Sint64;
typedef uint64_t Uint64;
typedef struct { int unused; } SDL_Window;
typedef struct { int unused; } SDL_Event;
typedef struct SDL_VideoDevice SDL_VideoDevice;
struct SDL_VideoDevice {
    void *wakeup_window;
    int (*WaitEventTimeout)(SDL_VideoDevice *, Sint64);
};
static SDL_VideoDevice *device;
static int initial_status;
static bool inject_on_peek;
static bool inject_in_wait;
static bool queued_event;
static bool wake_sent;
static bool wait_saw_wakeup_window;
static int waits;
static Uint64 ticks;

static void SDL_SetAtomicPointer(void **address, void *value)
{
    *address = value;
}

static Sint64 SDL_events_get_polling_interval(void)
{
    return SDL_MAX_SINT64;
}

static bool SDL_HasMainThreadCallbacks(void)
{
    return false;
}

static void SDL_PumpEventsInternal(bool sentinel)
{
    (void)sentinel;
    if (inject_on_peek) {
        inject_on_peek = false;
        queued_event = true;
    }
}

static Uint64 SDL_GetTicksNS(void)
{
    return ticks;
}

static int SDL_PeepEvents(SDL_Event *event, int count, int action, int first, int last)
{
    (void)event;
    (void)count;
    (void)first;
    (void)last;
    if (queued_event) {
        if (action == SDL_PEEKEVENT) {
            return 1;
        }
        queued_event = false;
        return 1;
    }
    if (action == SDL_PEEKEVENT && inject_on_peek) {
        inject_on_peek = false;
        queued_event = true;
        wake_sent = device->wakeup_window != NULL;
        device->wakeup_window = NULL;
        return 1;
    }
    return initial_status;
}

static int wait_event(SDL_VideoDevice *self, Sint64 timeout)
{
    (void)timeout;
    ++waits;
    wait_saw_wakeup_window = self->wakeup_window != NULL;
    if (inject_in_wait) {
        inject_in_wait = false;
        queued_event = true;
        wake_sent = self->wakeup_window != NULL;
        self->wakeup_window = NULL;
        return 1;
    }
    return wake_sent ? 1 : 0;
}

__WAIT_FUNCTION__

int main(void)
{
    SDL_Window window = {0};
    SDL_Event event = {0};
    SDL_VideoDevice video = {NULL, wait_event};
    device = &video;

    // Raced event arriving before wait is caught by SDL_PEEKEVENT without blocking.
    inject_on_peek = true;
    assert(SDL_WaitEventTimeout_Device(device, &window, &event, 0, 250) == 1);
    assert(waits == 0 && !queued_event);
    assert(device->wakeup_window == NULL);

    // Event arriving while blocked in wait_event sees armed wakeup_window and wakes.
    inject_in_wait = true;
    assert(SDL_WaitEventTimeout_Device(device, &window, &event, 0, 250) == 1);
    assert(wait_saw_wakeup_window && wake_sent && waits == 1 && !queued_event);
    assert(device->wakeup_window == NULL);

    initial_status = -1;
    assert(SDL_WaitEventTimeout_Device(device, &window, &event, 0, 250) == 0);
    assert(device->wakeup_window == NULL);
    initial_status = 1;
    assert(SDL_WaitEventTimeout_Device(device, &window, &event, 0, 250) == 1);
    assert(device->wakeup_window == NULL);
    initial_status = 0;
    ticks = 250;
    assert(SDL_WaitEventTimeout_Device(device, &window, &event, 0, 250) == 0);
    assert(device->wakeup_window == NULL);
    assert(waits == 1);
    return 0;
}
