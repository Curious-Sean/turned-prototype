# Licence exception for node-tikzjax

Copyright (C) 2026 the authors of Turned

Turned is licensed under the GNU Affero General Public License, version 3 (AGPL-3.0-only), see [LICENSE](LICENSE). The following permission applies in addition.

## Additional permission under GNU AGPL version 3 section 7

If you modify this Program, or any covered work, by linking or combining it with node-tikzjax (or a modified version of that library), containing parts covered by the terms of the LaTeX Project Public License 1.3c or the BaKoMa Fonts Licence, the licensors of this Program grant you additional permission to convey the resulting work. Corresponding Source for a non-source form of such a combination shall include the source code for the parts of node-tikzjax used as well as that of the covered work.

## Background

This section explains the exception and is not part of it.

- Turned draws circuit diagrams with the npm package [node-tikzjax](https://github.com/prinsss/node-tikzjax) (LPPL-1.3c), which contains TeX, PGF/TikZ and CircuiTikZ. The package runs on the server as a separate process. The browser receives only the finished image.
- The package depends on `@prinsss/dvi2html`, which is licensed under GPL-3.0.
- The images embed fonts from the BaKoMa Fonts Collection, Copyright (C) 1994, 1995, Basil K. Malyshev. Its licence permits embedding them in SVG and comes with the package in `css/bakoma/LICENCE`.
- No lawyer has reviewed this exception.
