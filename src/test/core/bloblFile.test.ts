import * as assert from 'assert';
import * as path from 'path';
import { fromPathOf, fromTargetOf, importersOf, loadsFile } from '../../core/bloblImporters';
import { plainPositions } from '../../core/bloblangPositions';
import { bloblangProcessors } from '../../core/bloblangProcessors';
import { parseYaml } from '../../core/yamlPath';

// Story 68: a `.blobl` file's own positions (`plainPositions`) and the processors that load it
// (`from "<path>"` resolved from the pipeline's working directory).

suite('core: .blobl files (story 68)', () => {
	test('LIVE_ERROR positions: line and code-point char are the file\'s own, clamped to the line and the text', () => {
		const text = 'root.a = 1\nroot.b = "😀" x\n';
		const at = plainPositions(text);
		assert.strictEqual(at.offsetAt(1, 1), 0);
		assert.strictEqual(at.offsetAt(2, 1), 11);
		// Char 13 (code points) is the space after the emoji's closing quote: the emoji is two UTF-16 units.
		assert.strictEqual(at.offsetAt(2, 13), text.indexOf(' x'));
		assert.strictEqual(at.offsetAt(1, 99), 10, 'past the line: its end');
		assert.strictEqual(at.offsetAt(99, 1), text.length - 1, 'past the last line: the end (the final line break)');
		assert.strictEqual(at.lineStart(2), 11);
		assert.strictEqual(plainPositions('').offsetAt(3, 3), 0);
	});

	test('fromPathOf: only a mapping that is just `from "<path>"`', () => {
		assert.strictEqual(fromPathOf('from "./flows/a.clean.blobl"'), './flows/a.clean.blobl');
		assert.strictEqual(fromPathOf('  from "x.blobl"\n'), 'x.blobl');
		assert.strictEqual(fromPathOf('from "a\\"b.blobl"'), 'a"b.blobl');
		assert.strictEqual(fromPathOf('import "x.blobl"'), undefined);
		assert.strictEqual(fromPathOf('from "x.blobl"\nroot.a = 1'), undefined);
		assert.strictEqual(fromPathOf('root = this'), undefined);
		assert.strictEqual(fromPathOf('from ""'), undefined);
	});

	test('ONE_IMPORTER / NO_IMPORTER: loadsFile resolves the path from the working directory (bug 67), absolute paths as they are', () => {
		const cwd = path.resolve('/work/project');
		const blobl = path.join(cwd, 'flows', 'p.clean.blobl');
		assert.ok(loadsFile('from "./flows/p.clean.blobl"', cwd, blobl));
		assert.ok(loadsFile('from "flows/p.clean.blobl"', cwd, blobl));
		assert.ok(loadsFile(`from ${JSON.stringify(blobl)}`, path.resolve('/elsewhere'), blobl));
		assert.ok(!loadsFile('from "./p.clean.blobl"', cwd, blobl), 'not relative to the pipeline\'s folder');
		assert.ok(!loadsFile('from "./flows/other.blobl"', cwd, blobl));
	});

	test('MANY_IMPORTERS: importersOf keeps every entry that loads the file, in document order', () => {
		const yaml = [
			'input:',
			'  generate:',
			'    mapping: \'from "./m.blobl"\'',
			'pipeline:',
			'  processors:',
			'    - label: clean',
			'      mapping: \'from "./m.blobl"\'',
			'    - mutation: \'from "./other.blobl"\'',
			'    - mutation: |',
			'        from "./m.blobl"',
			'output:',
			'  drop: {}',
			'',
		].join('\n');
		const cwd = path.resolve('/w');
		const found = importersOf(bloblangProcessors(parseYaml(yaml)), cwd, path.join(cwd, 'm.blobl'));
		assert.deepStrictEqual(found.map((p) => [p.path, p.label]), [
			['input.generate', undefined], ['pipeline.processors[0]', 'clean'], ['pipeline.processors[2]', undefined],
		]);
	});

	test('LINK / NO_FILE / INLINE (story 69): fromTargetOf resolves the path and places it between its quotes, in every YAML style', () => {
		const cwd = path.resolve('/work');
		const styles = [
			['single-quoted', "      mapping: 'from \"./flows/a.clean.blobl\"'"],
			['plain', '      mapping: from "./flows/a.clean.blobl"'],
			['double-quoted', '      mapping: "from \\"./flows/a.clean.blobl\\""'],
			['block', '      mapping: |\n        from "./flows/a.clean.blobl"'],
		];
		for (const [style, line] of styles) {
			const text = `pipeline:\n  processors:\n    - label: clean\n${line}\n`;
			const [p] = bloblangProcessors(parseYaml(text));
			const target = fromTargetOf(p, cwd);
			assert.strictEqual(target?.file, path.join(cwd, 'flows/a.clean.blobl'), style);
			assert.ok(target.range, style);
			assert.strictEqual(text.slice(target.range[0], target.range[1]), './flows/a.clean.blobl', style);
		}
		// An absolute path stays as it is.
		const abs = bloblangProcessors(parseYaml('pipeline:\n  processors:\n    - mapping: \'from "/x/y.blobl"\'\n'))[0];
		assert.strictEqual(fromTargetOf(abs, cwd)?.file, path.resolve('/x/y.blobl'));
		// INLINE: any other mapping has no target.
		const inline = bloblangProcessors(parseYaml('pipeline:\n  processors:\n    - mapping: root = this\n'))[0];
		assert.strictEqual(fromTargetOf(inline, cwd), undefined);
		const mixed = bloblangProcessors(parseYaml('pipeline:\n  processors:\n    - mapping: |\n        from "x.blobl"\n        root.a = 1\n'))[0];
		assert.strictEqual(fromTargetOf(mixed, cwd), undefined);
	});
});
