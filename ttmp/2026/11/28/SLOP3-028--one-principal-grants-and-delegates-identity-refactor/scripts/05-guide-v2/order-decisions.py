# Put D9 before D10 and D11 in the decisions table.
import pathlib
doc = pathlib.Path(__file__).parent.parent.parent / 'design-doc/01-one-principal-an-intern-s-guide-to-slop-s-identity-model-and-its-refactor.md'
lines = doc.read_text().split('\n')
i9 = next(i for i, l in enumerate(lines) if l.startswith('| D9 |'))
i10 = next(i for i, l in enumerate(lines) if l.startswith('| D10 |'))
d9 = lines.pop(i9)
lines.insert(i10, d9)
doc.write_text('\n'.join(lines))
