"""A local SMTP sink for the browser tests and screenshots: accepts every message on 127.0.0.1 and discards it.

Lets the demo instance run with email configured (no "Email is not configured" warnings in the guides) without any
mail leaving the machine. Usage: python tests/fake_smtp.py PORT_FILE"""
from __future__ import annotations

import socketserver
import sys


class Handler(socketserver.StreamRequestHandler):
    def reply(self, line: str) -> None:
        self.wfile.write((line + "\r\n").encode())

    def handle(self) -> None:
        self.reply("220 localhost fake-smtp ready")
        data = False
        for raw in self.rfile:
            line = raw.decode("utf-8", "replace").rstrip("\r\n")
            if data:
                if line == ".":
                    data = False
                    self.reply("250 OK: discarded")
                continue
            cmd = line[:4].upper()
            if cmd == "EHLO":
                self.wfile.write(b"250-localhost\r\n250 8BITMIME\r\n")
            elif cmd == "DATA":
                data = True
                self.reply("354 End data with <CR><LF>.<CR><LF>")
            elif cmd == "QUIT":
                self.reply("221 Bye")
                return
            else:  # HELO, MAIL, RCPT, RSET, NOOP
                self.reply("250 OK")


class Server(socketserver.ThreadingTCPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == "__main__":
    srv = Server(("127.0.0.1", 0), Handler)
    with open(sys.argv[1], "w") as f:
        f.write(str(srv.server_address[1]))
    srv.serve_forever()
