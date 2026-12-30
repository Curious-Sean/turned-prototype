# Licence texts for parts without their own

`bauen.ts` collects the licence of every npm package by itself. The files here cover the programs that come without their licence text: PostgreSQL with its libraries, `cloudflared`, and what is compiled into `@llamaindex/liteparse`.

| File | Covers | Source |
|---|---|---|
| `postgresql.txt` | PostgreSQL 17 | `COPYRIGHT` in postgres/postgres |
| `openssl.txt`, `icu.txt`, `libxml2.txt`, `lz4.txt`, `zstd.txt`, `zlib.txt` | libraries next to `postgres` | the project of each library |
| `krb5.txt` | the Kerberos libraries next to `postgres` in the Mac app | `NOTICE` in krb5/krb5 |
| `lgpl-2.1.txt` | `libintl-9.dll` (GNU gettext) and `libiconv-2.dll` (GNU libiconv) on Windows, `libiconv.2.dylib` on the Mac, unchanged except for the signature and replaceable. Sources: https://ftp.gnu.org/gnu/gettext/ and https://ftp.gnu.org/gnu/libiconv/ | Free Software Foundation |
| `liteparse.txt`, `pdfium.txt`, `tesseract.txt`, `leptonica.txt`, `liteparse-rust.txt` | `@llamaindex/liteparse` 2.26.0 and the libraries inside it | the project of each library, crates.io |
| `cloudflared.txt` | `cloudflared` 2026.12.2 for "Photo from phone" and the Go modules inside it | `LICENSE` in cloudflare/cloudflared, proxy.golang.org |

Check this list when `embedded-postgres`, `@llamaindex/liteparse` or `cloudflared` (`desktop/cloudflared.ts`) gets a new version.
