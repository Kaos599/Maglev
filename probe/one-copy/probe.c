// The few calls android.system.Os doesn't offer.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <jni.h>
#include <sys/resource.h>
#include <unistd.h>

// Returns 0, or the errno.
JNIEXPORT jint JNICALL
Java_com_maglev_probe_Native_fallocate(JNIEnv *env, jobject self, jint fd, jint mode, jlong offset, jlong length) {
    return fallocate64(fd, mode, offset, length) == 0 ? 0 : errno;
}

// Free space is only true once delayed writes have been given their blocks.
JNIEXPORT void JNICALL
Java_com_maglev_probe_Native_sync(JNIEnv *env, jobject self) {
    sync();
}

// Raises the open file limit as far as the app may, as Maglev's engine does at start. Returns the limit in force.
JNIEXPORT jlong JNICALL
Java_com_maglev_probe_Native_raiseOpenFiles(JNIEnv *env, jobject self) {
    struct rlimit64 r;
    if (getrlimit64(RLIMIT_NOFILE, &r) != 0) return -1;
    r.rlim_cur = r.rlim_max;
    setrlimit64(RLIMIT_NOFILE, &r);
    getrlimit64(RLIMIT_NOFILE, &r);
    return (jlong) r.rlim_cur;
}
