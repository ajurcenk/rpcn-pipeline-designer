// A local fake of GitHub (story 10), after `fakeRegistry.ts`: one HTTP server on 127.0.0.1 serving the three
// routes Try the latest skills… uses, so the try runs end to end with no network:
//   - `GET /repos/<owner>/<name>/commits/HEAD`: `head` (its sha and committer date);
//   - `GET /repos/<owner>/<name>/compare/<from>...<to>`: the commits `compare` holds for that pair (oldest first,
//     as GitHub lists them), with `total_commits`; an unknown pair is a 404;
//   - `GET /<owner>/<name>/tar.gz/<sha>`: the tarball `tarballs` holds for the sha.
// `failStatus` answers a route (`head`, `compare`, `tarball`) with a status instead; `rateLimited` answers the API
// routes with GitHub's rate-limit 403 (`x-ratelimit-remaining: 0`); `hang` never answers (a timeout). Every
// request is recorded, with its headers. `skillsTarball` builds a skills repository's tarball, as GitHub
// does (a pax global header, everything under `<owner>-<name>-<sha7>/`), from a folder on disk.

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as http from 'http';
import * as https from 'https';
import type * as net from 'net';
import * as path from 'path';
import type { GitHubEndpoints } from '../../adapters/assistant/skillsDownload';
import { paxPath, tarball, type TarEntry } from './fakeRegistry';

export type FakeGitHubRoute = 'head' | 'compare' | 'tarball';

/** A random commit sha. */
export const randomSha = (): string => crypto.randomBytes(20).toString('hex');

export interface SkillsTarballOptions {
	/** Every `rpcn_check.py`'s `MIN_VERSION_STR` set to this. */
	readonly minVersion?: string;
	/** Files (relative, `/`-separated) left out. */
	readonly omit?: readonly string[];
	/** More entries (their names relative to the top folder). */
	readonly extra?: readonly TarEntry[];
	/** `plugin.json`'s version set to this. */
	readonly version?: string;
}

function filesUnder(dir: string, rel = ''): string[] {
	const out: string[] = [];
	for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
		const r = rel ? `${rel}/${e.name}` : e.name;
		if (e.isDirectory()) {
			out.push(...filesUnder(dir, r));
		} else if (e.isFile()) {
			out.push(r);
		}
	}
	return out.sort();
}

/** A gzip'd tarball of the skills in `dir`, as GitHub serves a repository at `sha` (plus a README and an evals file outside the copy). */
export function skillsTarball(dir: string, sha: string, options: SkillsTarballOptions = {}, repo = 'ajurcenk/rpcn-skills'): Buffer {
	const top = `${repo.replace('/', '-')}-${sha.slice(0, 7)}`;
	const entries: TarEntry[] = [{ name: 'pax_global_header', type: 'g', content: `52 comment=${sha}\n` }, { name: `${top}/`, type: '5' }];
	const add = (name: string, content: string | Buffer, mode?: number) => {
		const full = `${top}/${name}`;
		if (full.length > 99) {
			entries.push(paxPath(full));
		}
		entries.push({ name: full.length > 99 ? full.slice(0, 99) : full, content, ...(mode !== undefined ? { mode } : {}) });
	};
	add('README.md', '# rpcn-skills\n');
	add('evals/run.py', 'print("not kept")\n');
	for (const rel of filesUnder(dir)) {
		if (options.omit?.includes(rel) || rel === 'PIN') {
			continue;
		}
		let content: string | Buffer = fs.readFileSync(path.join(dir, rel));
		if (options.minVersion && rel.endsWith('/rpcn_check.py')) {
			content = content.toString('utf8').replace(/^MIN_VERSION_STR = "[^"]*"/m, `MIN_VERSION_STR = "${options.minVersion}"`);
		}
		if (options.version && rel === '.claude-plugin/plugin.json') {
			content = JSON.stringify({ ...JSON.parse(content.toString('utf8')), version: options.version }, null, 2);
		}
		add(rel, content, rel.endsWith('.py') ? 0o755 : 0o644);
	}
	for (const e of options.extra ?? []) {
		entries.push({ ...e, name: `${top}/${e.name}` });
	}
	return tarball(entries);
}

export class FakeGitHub {
	readonly requests: { readonly url: string; readonly headers: http.IncomingHttpHeaders }[] = [];
	head: { readonly sha: string; readonly date: string } | undefined;
	readonly tarballs = new Map<string, Buffer>();
	/** `<from>...<to>` → the commit titles (oldest first) and, when more, the total. */
	readonly compare = new Map<string, { readonly titles: readonly string[]; readonly total?: number }>();
	readonly failStatus = new Map<FakeGitHubRoute, number>();
	rateLimited = false;
	hang = false;
	private server: http.Server | undefined;
	private port = 0;
	private secure = false;

	get url(): string {
		return `${this.secure ? 'https' : 'http'}://127.0.0.1:${this.port}`;
	}

	get endpoints(): GitHubEndpoints {
		return { api: this.url, codeload: this.url };
	}

	/** The requests of one route. */
	requestsOf(route: FakeGitHubRoute): string[] {
		return this.requests.map((r) => r.url).filter((u) => FakeGitHub.routeOf(u)?.route === route);
	}

	private static routeOf(url: string): { route: FakeGitHubRoute; rest: string } | undefined {
		const p = url.split('?')[0];
		let m = /^\/repos\/[^/]+\/[^/]+\/commits\/HEAD$/.exec(p);
		if (m) {
			return { route: 'head', rest: '' };
		}
		m = /^\/repos\/[^/]+\/[^/]+\/compare\/([^/]+)$/.exec(p);
		if (m) {
			return { route: 'compare', rest: decodeURIComponent(m[1]) };
		}
		m = /^\/[^/]+\/[^/]+\/tar\.gz\/([0-9a-f]{40})$/.exec(p);
		return m ? { route: 'tarball', rest: m[1] } : undefined;
	}

	/** Starts it, over TLS with `tlsOptions` (`selfSignedCert`). */
	async start(tlsOptions?: { readonly key: string; readonly cert: string }): Promise<void> {
		this.secure = tlsOptions !== undefined;
		const handler: http.RequestListener = (req, res) => {
			this.requests.push({ url: req.url ?? '', headers: req.headers });
			if (this.hang) {
				return;
			}
			const json = (status: number, body: unknown, headers: http.OutgoingHttpHeaders = {}) => {
				res.writeHead(status, { 'content-type': 'application/json', ...headers });
				res.end(JSON.stringify(body));
			};
			const route = FakeGitHub.routeOf(req.url ?? '');
			if (!route) {
				json(404, { message: 'Not Found' });
				return;
			}
			const status = this.failStatus.get(route.route);
			if (status !== undefined) {
				json(status, { message: `Fake ${status}` });
				return;
			}
			if (this.rateLimited && route.route !== 'tarball') {
				json(403, { message: 'API rate limit exceeded for 127.0.0.1.' }, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600) });
				return;
			}
			switch (route.route) {
				case 'head':
					if (!this.head) {
						json(404, { message: 'Not Found' });
						return;
					}
					json(200, { sha: this.head.sha, commit: { message: 'Head', committer: { date: this.head.date }, author: { date: this.head.date } } });
					return;
				case 'compare': {
					const c = this.compare.get(route.rest);
					if (!c) {
						json(404, { message: 'Not Found' });
						return;
					}
					json(200, { status: 'ahead', total_commits: c.total ?? c.titles.length, commits: c.titles.map((t) => ({ sha: randomSha(), commit: { message: `${t}\n\nThe body.` } })) });
					return;
				}
				case 'tarball': {
					const body = this.tarballs.get(route.rest);
					if (!body) {
						json(404, { message: 'Not Found' });
						return;
					}
					res.writeHead(200, { 'content-type': 'application/x-gzip', 'content-length': body.length });
					res.end(body);
					return;
				}
			}
		};
		this.server = tlsOptions ? https.createServer(tlsOptions, handler) : http.createServer(handler);
		await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve));
		this.port = (this.server!.address() as net.AddressInfo).port;
	}

	reset(): void {
		this.requests.length = 0;
		this.head = undefined;
		this.tarballs.clear();
		this.compare.clear();
		this.failStatus.clear();
		this.rateLimited = false;
		this.hang = false;
	}

	async stop(): Promise<void> {
		this.server?.closeAllConnections();
		await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
	}
}
