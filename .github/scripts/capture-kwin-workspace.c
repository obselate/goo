#include <gio/gio.h>
#include <gio/gunixfdlist.h>
#include <fcntl.h>
#include <stdio.h>
#include <sys/stat.h>
#include <unistd.h>

int main(int argc, char **argv) {
    if (argc != 2) return 2;
    int file = open(argv[1], O_RDWR | O_CREAT | O_TRUNC | O_CLOEXEC, 0600);
    if (file < 0) { perror(argv[1]); return 1; }
    GError *error = NULL;
    GUnixFDList *fds = g_unix_fd_list_new();
    int handle = g_unix_fd_list_append(fds, file, &error);
    GDBusConnection *bus = handle < 0 ? NULL : g_bus_get_sync(G_BUS_TYPE_SESSION, NULL, &error);
    GVariant *reply = bus ? g_dbus_connection_call_with_unix_fd_list_sync(bus,
        "org.kde.KWin.ScreenShot2", "/org/kde/KWin/ScreenShot2", "org.kde.KWin.ScreenShot2", "CaptureWorkspace",
        g_variant_new("(@a{sv}h)", g_variant_new_array(G_VARIANT_TYPE("{sv}"), NULL, 0), handle),
        G_VARIANT_TYPE("(a{sv})"), G_DBUS_CALL_FLAGS_NONE, 3000, fds, NULL, NULL, &error) : NULL;
    if (!reply) { fprintf(stderr, "KWin capture: %s\n", error->message); return 1; }
    GVariant *info = g_variant_get_child_value(reply, 0);
    guint32 width, height, stride, format;
    if (!g_variant_lookup(info, "width", "u", &width) || !g_variant_lookup(info, "height", "u", &height)
        || !g_variant_lookup(info, "stride", "u", &stride) || !g_variant_lookup(info, "format", "u", &format)) {
        fprintf(stderr, "KWin capture did not report image metadata\n");
        return 1;
    }
    for (int attempt = 0; attempt < 100; ++attempt) {
        struct stat state;
        if (fstat(file, &state) == 0 && state.st_size == (off_t)stride * height) {
            printf("%u %u %u %u\n", width, height, stride, format);
            return 0;
        }
        g_usleep(10000);
    }
    fprintf(stderr, "KWin capture did not finish writing the image\n");
    return 1;
}
