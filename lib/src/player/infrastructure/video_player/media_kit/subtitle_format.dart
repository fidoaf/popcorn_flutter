/// Converts ASS/SSA override tags embedded in SRT/WebVTT subtitles (for example
/// `{\an8}`, `{\i1}`, `\N`) into WebVTT the native subtitle view understands:
/// italic, bold and underline toggles become `<i>`, `<b>` and `<u>`, `\N` / `\n`
/// become line breaks, `\h` a non-breaking space, and every other override block
/// (positions, colours, fades, fonts...) is removed instead of shown as text.
String normalizeAssOverrides(String text) => text
    .replaceAllMapped(RegExp(r'\{([^}]*)\}'), (match) {
      final block = match[1]!;
      if (!block.contains(r'\')) return '';
      final tags = StringBuffer();
      // Only pure numeric toggles count, so \blur2 or \bord3 are not mistaken for \b.
      for (final tag in RegExp(r'\\([ibu])(\d+)(?=\\|$)').allMatches(block)) {
        tags.write(tag[2] == '0' ? '</${tag[1]}>' : '<${tag[1]}>');
      }
      return tags.toString();
    })
    .replaceAll(RegExp(r'\\[Nn]'), '\n')
    .replaceAll(r'\h', '\u00a0');
