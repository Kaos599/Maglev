"""Reject external routes, active non-loopback links and unexpected devices."""
import os
from pathlib import Path
import socket

def active_interfaces():
    devices = {name for _, name in socket.if_nameindex()}
    fallbacks = {"tunl0","gre0","gretap0","erspan0","ip_vti0","ip6_vti0","sit0","ip6tnl0","ip6gre0"}
    if devices - fallbacks != {"lo"}:
        raise RuntimeError(f"unexpected network interfaces {devices}")
    active = {dev for dev in devices if int(Path(f"/sys/class/net/{dev}/flags").read_text(), 16) & 1}
    if active != {"lo"} or len(Path("/proc/net/route").read_text().splitlines()) != 1:
        raise RuntimeError("external route or active interface")
    for line in Path("/proc/net/ipv6_route").read_text().splitlines():
        if line.split()[-1] != 'lo':
            raise RuntimeError("non-loopback IPv6 route")
    return active

if __name__ == '__main__':
    print(socket.if_nameindex(), active_interfaces(), os.sched_getaffinity(0))
    if len(os.sched_getaffinity(0)) != 1:
        raise RuntimeError("CPU affinity")
    print(Path("/sys/fs/cgroup/cpu.max").read_text())
