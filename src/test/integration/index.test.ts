// The integration suites, in the order they must run (ticket 2.12): mocha would otherwise load
// separate files in an order of its own, and the activation suite must come first (its NON_YAML
// test checks the extension is not active yet; the later suites expect it to be active).
import * as vscode from 'vscode';
import './suites/00-activation';
import './suites/10-schema';
import './suites/20-gap-completion';
import './suites/30-bloblang';
import './suites/40-snippets';
import './suites/50-lint';
import './suites/60-run';
import './suites/61-run-real';
import './suites/62-unit-tests';
import './suites/70-feedback';
import './suites/80-graph-panel';
import './suites/81-graph-navigation';
import './suites/82-graph-markers';
import './suites/83-graph-empty-states';
import './suites/84-graph-auto-open';
import './suites/85-graph-keyboard';
import './suites/86-graph-interactions';
import './suites/90-bloblang-panel';
import './suites/91-bloblang-diagnostics';
import './suites/92-design-links';
import './suites/95-environment-view';
import './suites/96-cloud';
import './suites/97-logs';
import './suites/98-metrics';
import './suites/98a-run-log';
import './suites/99-metrics-access';
import './suites/99b-cloud-metrics';
import './suites/99c-assistant';
import './suites/99d-assistant-design';
import './suites/99e-assistant-test';
import './suites/99f-assistant-existing';
import './suites/99g-assistant-runtime';
import './suites/99h-assistant-sdk';

// Root hook (ticket 3.10): auto-open defaults to on, and the suites open detected YAML, so every
// suite runs with it off; the 3.10 tests turn it on. A setting write does not activate the extension.
suiteSetup(async () => {
	await vscode.workspace.getConfiguration('redpandaConnect').update('autoOpenGraph', false, vscode.ConfigurationTarget.Global);
});
