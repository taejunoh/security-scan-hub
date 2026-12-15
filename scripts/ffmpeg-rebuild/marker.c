/* Local load probe for disposable development builds. Never overwrite a file. */
#ifdef _WIN32
#include <windows.h>
#else
#include <stdio.h>
#include <stdlib.h>
#endif

__attribute__((constructor)) static void sechub_recipient_loaded(void)
{
    const char message[] = "SECHUB_RECIPIENT_FFMPEG_LOADED\n";
#ifdef _WIN32
    /* DLL initialization can run before the CRT has set up wide stdio. */
    wchar_t path[1024];
    DWORD length = GetEnvironmentVariableW(L"SEC_HUB_FFMPEG_MARKER", path, 1024);
    if (length && length < 1024) {
        HANDLE file = CreateFileW(path, GENERIC_WRITE, 0, NULL, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, NULL);
        if (file != INVALID_HANDLE_VALUE) {
            DWORD written;
            WriteFile(file, message, sizeof(message) - 1, &written, NULL);
            CloseHandle(file);
        }
    }
#else
    const char *path = getenv("SEC_HUB_FFMPEG_MARKER");
    FILE *file = path && *path ? fopen(path, "wbx") : NULL;
    fputs(message, stderr);
    if (file) {
        fputs(message, file);
        fclose(file);
    }
#endif
}
