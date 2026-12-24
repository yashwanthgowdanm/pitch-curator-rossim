"""Text messages between the computer and the ESP32: `BODY*XX`, XX = XOR checksum."""


def checksum(body):
    x = 0
    for b in body.encode("ascii"):
        x ^= b
    return x


def pack(name, *values):
    body = ",".join([name] + [f"{v:.4f}" if isinstance(v, float) else str(int(v)) for v in values])
    return f"{body}*{checksum(body):02X}\n".encode("ascii")


def unpack(line):
    """Return (name, [floats]) or None if the line is damaged."""
    try:
        body, _, tail = line.decode("ascii").strip().rpartition("*")
        if not body or int(tail, 16) != checksum(body):
            return None
        name, *vals = body.split(",")
        return name, [float(v) for v in vals]
    except ValueError:
        return None
