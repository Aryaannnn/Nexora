"""What the programs that hear and speak are not allowed to do.

Nothing from `app` is imported here, and nothing large: the limits must be set first.
"""

import sys


def limit(megabytes: int, seconds: int, threads: int) -> None:
    try:
        import resource
    except ImportError:
        return  # Windows without Docker. There, only the starter limits the time.
    memory = megabytes * 1024 * 1024
    resource.setrlimit(resource.RLIMIT_AS, (memory, memory))
    # The system adds up the time of all threads.
    resource.setrlimit(resource.RLIMIT_CPU, (seconds * threads, seconds * threads))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))  # Nothing is saved.


def stay_offline() -> None:
    """The model is in a folder. If a library wants to go online, it fails.

    Our environment switches off the reports that onnxruntime sends to Microsoft. This
    makes sure of it, for that library and for all others.
    """
    if sys.platform == "linux":
        forbid_sockets()

    def refuse(event: str, _details: tuple[object, ...]) -> None:
        if event in {"socket.connect", "socket.getaddrinfo", "socket.sendto"}:
            raise PermissionError("This program must not open connections.")

    sys.addaudithook(refuse)


def forbid_sockets() -> None:
    """Linux itself refuses every new socket, also to code that is not Python.

    This is a "seccomp" filter: a few steps that Linux runs before each system call. It
    cannot be removed again, and it also counts for all threads that start later.
    """
    import ctypes
    import platform
    import struct

    # Each kind of processor has its own number for the system call "socket".
    processor, socket_call = {
        "x86_64": (0xC000003E, 41),
        "aarch64": (0xC00000B7, 198),
    }[platform.machine()]
    load, equal, at_least, answer = 0x20, 0x15, 0x35, 0x06
    allow, refuse = 0x7FFF0000, 0x00050000 | 13  # 13 is "permission denied".
    steps = [
        (load, 0, 0, 4),  # Which processor?
        (equal, 0, 5, processor),
        (load, 0, 0, 0),  # Which system call?
        (equal, 3, 0, socket_call),
        (equal, 2, 0, 425),  # io_uring can open connections too.
        (at_least, 1, 0, 0x40000000),  # A second set of numbers for the same calls.
        (answer, 0, 0, allow),
        (answer, 0, 0, refuse),
    ]
    code = ctypes.create_string_buffer(b"".join(struct.pack("HBBI", *s) for s in steps))
    pointer = ctypes.cast(code, ctypes.c_void_p).value
    program = ctypes.create_string_buffer(struct.pack("HP", len(steps), pointer))
    system = ctypes.CDLL(None, use_errno=True)
    no_new_rights, filter_calls, with_steps = 38, 22, 2
    if system.prctl(no_new_rights, 1, 0, 0, 0) or system.prctl(
        filter_calls, with_steps, program, 0, 0
    ):
        raise OSError(ctypes.get_errno(), "The network could not be switched off.")
