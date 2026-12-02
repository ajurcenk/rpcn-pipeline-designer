import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { extractTarball, UnsafeArchive } from '../../../adapters/assistant/runtime';
import {
	binaryTooOld, commitTitles, copyMinVersion, copyUses, LATEST_RECORD_FILE, readRecord, writeRecord, recordCopyUse, removeUnusedCopies, downloadedCopy, downloadSkills, githubStatusError, installSkills, keptEntry, latestCommit, minVersionOf, missingFile, parseRecord,
	SKILLS_CHECKOUT_FILES, SKILLS_SCRIPT_FILES, SkillsDownloadError, validRepository,
} from '../../../adapters/assistant/skillsDownload';
import { confirmDetail } from '../../../adapters/vscode/assistantSkills';
import { skillsSourceOf } from '../../../adapters/vscode/assistantView';
import { REPO_ROOT } from '../../helpers/fakeBinary';
import { FakeGitHub, randomSha, skillsTarball } from '../../helpers/fakeGitHub';
import { tarball } from '../../helpers/fakeRegistry';

// Story 10: the latest skills from GitHub: the parse of a copy's minimum binary, the filter of the download,
// the source choice, and the download, checks and swap against the local fake GitHub (never the real one).
suite('assistant latest skills (story 10)', () => {
	const BUNDLED = path.join(REPO_ROOT, 'assets', 'rpcn-skills');
	let dir: string;
	setup(() => {
		dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rpcn-skills-dl-')));
	});
	teardown(() => fs.rmSync(dir, { recursive: true, force: true }));

	test('the minimum binary: MIN_VERSION_STR at a line start, a version only; the highest of the copy\'s scripts', () => {
		assert.strictEqual(minVersionOf('x = 1\nMIN_VERSION_STR = "4.100.0"\n'), '4.100.0');
		assert.strictEqual(minVersionOf('MIN_VERSION_STR: str = \'4.130.0\''), '4.130.0');
		assert.strictEqual(minVersionOf('  MIN_VERSION_STR = "4.1.0"'), undefined, 'not at a line start');
		assert.strictEqual(minVersionOf('MIN_VERSION_STR = "latest"'), undefined);
		assert.strictEqual(minVersionOf('nothing'), undefined);
		assert.strictEqual(copyMinVersion(BUNDLED), '4.100.0', 'the bundled copy');
		assert.ok(binaryTooOld('4.130.0', '4.112.0'));
		assert.ok(!binaryTooOld('4.112.0', '4.112.0'));
		assert.ok(!binaryTooOld('4.100.0', '4.112.0'));
		assert.ok(!binaryTooOld(undefined, '4.112.0'));
		assert.ok(!binaryTooOld('4.130.0', undefined), 'no binary: not judged');
		assert.ok(binaryTooOld('4.130.0', '4.130.0-rc1'), 'a pre-release is older');
	});

	test('the filter: only skills/ and .claude-plugin/; the checks: the checkout files and each skill\'s rpcn_check.py', () => {
		assert.ok(keptEntry('skills/rpcn-design/SKILL.md'));
		assert.ok(keptEntry('.claude-plugin/plugin.json'));
		assert.ok(keptEntry('skills'));
		assert.ok(!keptEntry('README.md'));
		assert.ok(!keptEntry('evals/run.py'));
		assert.ok(!keptEntry('skillsx/a'));
		assert.strictEqual(missingFile(BUNDLED), undefined, 'the bundled copy is complete');
		assert.strictEqual(SKILLS_SCRIPT_FILES.length, 3);
		assert.strictEqual(SKILLS_CHECKOUT_FILES.length, 4);
		assert.strictEqual(missingFile(dir), path.join('.claude-plugin', 'plugin.json'));
	});

	test('the unpacking with a filter: the rest is skipped; a link is refused even outside the kept folders', async () => {
		const file = path.join(dir, 'a.tgz');
		fs.writeFileSync(file, tarball([
			{ name: 'top/README.md', content: 'r' },
			{ name: 'top/skills/a.txt', content: 'a' },
			{ name: 'top/evals/x/y.py', content: 'y' },
		]));
		assert.deepStrictEqual(await extractTarball(file, path.join(dir, 'out'), undefined, keptEntry), ['skills/a.txt']);
		assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'out')), ['skills']);
		fs.writeFileSync(file, tarball([{ name: 'top/docs/link', type: '2', linkname: '../x' }]));
		await assert.rejects(extractTarball(file, path.join(dir, 'out2'), undefined, keptEntry), UnsafeArchive);
		fs.writeFileSync(file, tarball([{ name: 'top/docs/../../x', content: 'x' }]));
		await assert.rejects(extractTarball(file, path.join(dir, 'out3'), undefined, keptEntry), UnsafeArchive);
	});

	test('the source: a value set wins (unknown: bundled); unset, a non-empty skillsPath is path (an old setup)', () => {
		assert.strictEqual(skillsSourceOf(undefined, undefined), 'bundled');
		assert.strictEqual(skillsSourceOf({}, ''), 'bundled');
		assert.strictEqual(skillsSourceOf({}, '  '), 'bundled');
		assert.strictEqual(skillsSourceOf({}, '/some/checkout'), 'path', 'LEGACY_PATH');
		assert.strictEqual(skillsSourceOf({ globalValue: 'bundled' }, '/some/checkout'), 'bundled');
		assert.strictEqual(skillsSourceOf({ globalValue: 'latest' }, ''), 'latest');
		assert.strictEqual(skillsSourceOf({ globalValue: 'path' }, ''), 'path');
		assert.strictEqual(skillsSourceOf({ globalValue: 'nope' }, '/x'), 'bundled');
	});

	test('the record, the repository and the GitHub statuses', () => {
		const sha = randomSha();
		assert.deepStrictEqual(parseRecord({ sha, date: 'd', version: '1', extra: 1 }), { sha, date: 'd', version: '1' });
		assert.strictEqual(parseRecord({ sha: 'abc', date: 'd', version: '1' }), undefined);
		assert.strictEqual(parseRecord({ sha: '../x', date: 'd', version: '1' }), undefined, 'never a path');
		assert.strictEqual(parseRecord(undefined), undefined);
		// The record's file: written, read back at once, removed; a malformed one is none.
		const root = path.join(dir, 'records');
		assert.strictEqual(readRecord(root), undefined);
		writeRecord(root, { sha, date: 'd', version: '1' });
		assert.deepStrictEqual(readRecord(root), { sha, date: 'd', version: '1' });
		const next = randomSha();
		writeRecord(root, { sha: next, date: 'e', version: '' });
		assert.deepStrictEqual(readRecord(root), { sha: next, date: 'e', version: '' });
		assert.deepStrictEqual(fs.readdirSync(root), [LATEST_RECORD_FILE], 'no temporary file left');
		fs.writeFileSync(path.join(root, LATEST_RECORD_FILE), '{');
		assert.strictEqual(readRecord(root), undefined);
		writeRecord(root, undefined);
		assert.deepStrictEqual(fs.readdirSync(root), []);
		assert.ok(validRepository('ajurcenk/rpcn-skills'));
		assert.ok(validRepository('a-b/c.d_e'));
		for (const bad of ['', 'x', 'a/b/c', '../x', 'a/..', 'a b/c', 'a/b?x', 5]) {
			assert.ok(!validRepository(bad), String(bad));
		}
		const rate = githubStatusError({ status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' }, body: { message: 'API rate limit exceeded' } }, 'o/n');
		assert.strictEqual(rate.problem, 'rateLimit');
		assert.match(rate.message, /^GitHub's rate limit was reached; try again after \d\d:\d\d UTC\.$/);
		assert.strictEqual(githubStatusError({ status: 403, headers: {}, body: { message: 'Forbidden' } }, 'o/n').problem, 'http');
		assert.strictEqual(githubStatusError({ status: 404, headers: {}, body: undefined }, 'o/n').message, 'GitHub has no repository o/n (404).');
		assert.strictEqual(githubStatusError({ status: 500, headers: {}, body: undefined }, 'o/n').message, 'GitHub answered 500.');
	});

	test('the confirm: the version, the commit and its date, the changes (at most 20, "…and N more"), the warning', () => {
		const sha = randomSha();
		const detail = confirmDetail('o/n', { sha, date: '2026-12-02T10:00:00Z', version: '0.2.0', minVersion: '4.100.0' }, { titles: ['c', 'b', 'a'], total: 25 }, 'the bundled copy');
		assert.ok(detail.startsWith(`Version 0.2.0 (plugin.json): commit ${sha.slice(0, 7)} of 2 Dec 2026, the newest on o/n's default branch. It is not a reviewed release.`), detail);
		assert.ok(detail.includes('Changes since the bundled copy:\n  • c\n  • b\n  • a\n  …and 22 more'), detail);
		assert.ok(detail.endsWith('These skills run code on your machine (their checks run without asking).'), detail);
		assert.ok(confirmDetail('o/n', { sha, date: '', version: '', minVersion: undefined }, undefined, 'the copy in use').includes('The changes since the copy in use could not be listed.'));
	});

	test('the copy-use records: a window\'s start removes the copies neither the latest nor a live window uses', () => {
		const root = path.join(dir, 'root');
		const [latest, usedLive, usedDead, unused] = [randomSha(), randomSha(), randomSha(), randomSha()];
		for (const sha of [latest, usedLive, usedDead, unused]) {
			fs.mkdirSync(path.join(root, sha, 'skills'), { recursive: true });
		}
		recordCopyUse(root, usedDead, 111);
		recordCopyUse(root, unused, 222);
		recordCopyUse(root, usedLive, 222);
		assert.deepStrictEqual(copyUses(root).map((u) => `${u.sha.slice(0, 7)}.${u.pid}`).sort(), [`${usedDead.slice(0, 7)}.111`, `${usedLive.slice(0, 7)}.222`].sort(),
			'a window\'s record of another copy is replaced');
		recordCopyUse(root, 'not-a-sha', 1);
		recordCopyUse(root, latest, 0);
		assert.strictEqual(copyUses(root).length, 2, 'nothing recorded for a bad sha or pid');
		const removed = removeUnusedCopies(root, latest, (pid) => pid === 222);
		assert.deepStrictEqual(removed.sort(), [usedDead, unused].sort());
		assert.deepStrictEqual(fs.readdirSync(root).sort(), [latest, usedLive, `${usedLive}.222`].sort(), 'the dead window\'s record gone too');
		assert.deepStrictEqual(removeUnusedCopies(path.join(dir, 'none'), undefined), [], 'no folder: nothing');
		assert.deepStrictEqual(removeUnusedCopies(root, undefined, () => false).sort(), [latest, usedLive].sort(), 'no record, no live window: every copy');
	});

	suite('against the fake GitHub', () => {
		let github: FakeGitHub;
		const controller = () => new AbortController();
		suiteSetup(async () => {
			github = new FakeGitHub();
			await github.start();
		});
		suiteTeardown(async () => github.stop());
		setup(() => github.reset());
		const options = () => ({ signal: controller().signal, agentFor: () => undefined, endpoints: github.endpoints });

		test('the resolve, the changes, the download, the checks and the swap; older copies removed', async () => {
			const sha = randomSha();
			github.head = { sha, date: '2026-12-02T10:00:00Z' };
			github.tarballs.set(sha, skillsTarball(BUNDLED, sha, { version: '0.3.0' }));
			github.compare.set(`a...${sha}`, { titles: ['one', 'two'] });
			assert.deepStrictEqual(await latestCommit('o/n', options()), { sha, date: '2026-12-02T10:00:00Z' });
			assert.deepStrictEqual(await commitTitles('o/n', 'a', sha, options()), { titles: ['two', 'one'], total: 2 });
			assert.strictEqual(await commitTitles('o/n', 'b', sha, options()), undefined, 'no compare: not listed');
			const root = path.join(dir, 'root');
			const old = path.join(root, randomSha());
			fs.cpSync(BUNDLED, old, { recursive: true });
			const staged = await downloadSkills({ ...options(), root, repo: 'o/n', sha, date: '2026-12-02T10:00:00Z', binaryVersion: '4.112.0' });
			assert.strictEqual(staged.version, '0.3.0');
			assert.strictEqual(staged.minVersion, '4.100.0');
			assert.ok(fs.existsSync(path.join(staged.dir, 'skills', 'rpcn-test', 'SKILL.md')));
			assert.ok(!fs.existsSync(path.join(staged.dir, 'README.md')) && !fs.existsSync(path.join(staged.dir, 'evals')));
			assert.ok(fs.existsSync(old), 'nothing removed before the swap');
			const final = installSkills(root, staged);
			assert.strictEqual(final, path.join(root, sha));
			assert.deepStrictEqual(fs.readdirSync(root).sort(), [path.basename(old), sha].sort(), 'the staging gone; the older copy kept');
			assert.strictEqual(downloadedCopy(root, { sha, date: '', version: '' }), final);
			fs.rmSync(path.join(final, 'skills', 'rpcn-author', 'scripts', 'rpcn_check.py'));
			assert.strictEqual(downloadedCopy(root, { sha, date: '', version: '' }), undefined, 'an incomplete copy is none');
		});

		test('a failure leaves no staging: a missing skill, a binary too old, a bad archive, a 404', async () => {
			const root = path.join(dir, 'root');
			const sha = randomSha();
			const attempt = async (problem: string) => {
				await assert.rejects(downloadSkills({ ...options(), root, repo: 'o/n', sha, date: '', binaryVersion: '4.112.0' }), (err: unknown) => err instanceof SkillsDownloadError && err.problem === problem);
				assert.deepStrictEqual(fs.readdirSync(root), [], problem);
			};
			github.tarballs.set(sha, skillsTarball(BUNDLED, sha, { omit: ['skills/rpcn-test/SKILL.md'] }));
			await attempt('notCopy');
			github.tarballs.set(sha, skillsTarball(BUNDLED, sha, { minVersion: '4.130.0' }));
			await attempt('oldBinary');
			github.tarballs.set(sha, Buffer.from('not a tarball'));
			await attempt('badArchive');
			github.tarballs.delete(sha);
			await attempt('http');
		});
	});
});
