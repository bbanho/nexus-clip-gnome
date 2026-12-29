// Static boundary tests for the invariants that are hard to exercise outside the
// shell (CP-01..CP-03 in docs/CRITICAL_POINTS.md).
//
// These are intentionally source-level checks: importing `extension.js` or
// `actions.js` requires GNOME Shell's resource modules and a live compositor.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(ROOT, relative), 'utf8');

const SHELL_MODULES = [
    'extension/extension.js',
    ...fs
        .readdirSync(path.join(ROOT, 'extension/lib'))
        .filter(name => name.endsWith('.js'))
        .map(name => `extension/lib/${name}`),
];

function functionBody(source, name) {
    const start = source.indexOf(`function ${name}(`);
    assert.notEqual(start, -1, `function ${name} not found`);

    // Skip the parameter list: destructured parameters also contain braces.
    const parenStart = source.indexOf('(', start);
    let parenDepth = 0;
    let index = parenStart;
    for (; index < source.length; index++) {
        if (source[index] === '(')
            parenDepth++;
        else if (source[index] === ')') {
            parenDepth--;
            if (parenDepth === 0)
                break;
        }
    }

    const open = source.indexOf('{', index);
    assert.notEqual(open, -1, `function ${name} has no body`);
    let depth = 0;
    for (index = open; index < source.length; index++) {
        if (source[index] === '{')
            depth++;
        else if (source[index] === '}') {
            depth--;
            if (depth === 0)
                return source.slice(open, index + 1);
        }
    }
    throw new Error(`unterminated function ${name}`);
}

test('shell-process modules do not import GTK, Adw, or Node builtins', () => {
    const forbidden = [
        /gi:\/\/Gtk/,
        /gi:\/\/Adw/,
        /from\s+['"]node:/,
        /require\(\s*['"]node:/,
    ];

    for (const file of SHELL_MODULES) {
        const source = read(file);
        for (const pattern of forbidden)
            assert.doesNotMatch(source, pattern, `${file} matches ${pattern}`);
    }
});

test('execute dispatches the audited, mirror, status and provenance modes', () => {
    const body = functionBody(read('extension/lib/actions.js'), 'execute');
    for (const mode of ['audit-import', 'mirror-import', 'status', 'provenance'])
        assert.match(body, new RegExp(`case ['"]${mode}['"]`), `missing dispatch for ${mode}`);
});

test('audited import goes through the single-magic-number gate', () => {
    const source = read('extension/lib/actions.js');
    assert.match(source, /auditText\s*\(/);
    const body = functionBody(source, 'doAuditImport');
    assert.match(body, /auditText\s*\(/);
    assert.doesNotMatch(body, /writeClipboard\s*\(/);
});

test('mirror import is the only new explicit system-clipboard export', () => {
    const source = read('extension/lib/actions.js');
    assert.match(functionBody(source, 'doMirrorImport'), /writeClipboard\s*\(/);
});

test('provenance never emits free text to the KV/harness boundary', () => {
    const body = functionBody(read('extension/lib/actions.js'), 'doProvenance');
    assert.match(body, /kvProjection\s*\(/);
    assert.doesNotMatch(body, /nexus_address|nexus_signal|writeClipboard/);
});

test('provenance binds the origin prompt and records the local origin item', () => {
    const body = functionBody(read('extension/lib/actions.js'), 'doProvenance');
    assert.match(body, /top\.prompt/);
    assert.match(body, /top\.parentId/);
    assert.match(body, /origin:/);
});

test('prefs is the only GTK/Adw consumer', () => {
    const prefs = read('extension/prefs.js');
    assert.match(prefs, /gi:\/\/Gtk/);
    assert.match(prefs, /gi:\/\/Adw/);
});

test('shell-process modules no longer reference the removed GTK selector', () => {
    for (const file of SHELL_MODULES)
        assert.doesNotMatch(read(file), /selector\.js|\bopenSelector\b/);
});

test('inference paths never write the system clipboard', () => {
    const source = read('extension/lib/actions.js');

    for (const name of [
        'doPushProcess',
        'doProcess',
        'doRunNext',
        'doDrain',
        'doPop',
        'doImport',
        'doAuditImport',
        'doStatus',
        'doProvenance',
        'doTapeCollect',
        'doTapeCombine',
        'doTapeFlip',
        'doTapeUnfold',
    ]) {
        assert.doesNotMatch(
            functionBody(source, name),
            /writeClipboard\s*\(/,
            `${name} must not write the system clipboard`
        );
    }
});

test('only explicit copy-top, mirror-import, tape-deposit and tape-tuple export to the system clipboard', () => {
    const source = read('extension/lib/actions.js');
    assert.match(functionBody(source, 'doCopyTop'), /writeClipboard\s*\(/);
    assert.match(functionBody(source, 'doMirrorImport'), /writeClipboard\s*\(/);
    assert.match(functionBody(source, 'doTapeDeposit'), /writeClipboard\s*\(/);
    assert.match(functionBody(source, 'doTapeTuple'), /writeClipboard\s*\(/);

    // One definition + one call site in each explicit export action.
    assert.equal((source.match(/writeClipboard\s*\(/g) ?? []).length, 5);
});

test('only the HUD viewer exports an item; the live panel, status chip, and combine picker do not', () => {
    const hud = read('extension/lib/hud.js');
    assert.match(
        functionBody(hud, 'showStackView'),
        /St\.Clipboard[\s\S]*\.set_text\s*\(/
    );
    assert.doesNotMatch(functionBody(hud, 'createLivePanel'), /St\.Clipboard/);
    assert.doesNotMatch(functionBody(hud, 'createStatusChip'), /St\.Clipboard/);
    assert.doesNotMatch(functionBody(hud, 'showCombinePicker'), /St\.Clipboard/);
});

test('St.BoxLayout uses `orientation`, never the property removed in GNOME 51', () => {
    for (const file of SHELL_MODULES) {
        assert.doesNotMatch(read(file), /\bvertical\s*:/, `${file} uses removed St property "vertical"`);
        assert.doesNotMatch(
            read(file),
            /new\s+St\.BoxLayout\s*\(\s*\{[\s\S]*?\bspacing\s*:\s*\d+\s*[,\}]/,
            `${file} passes "spacing" to St.BoxLayout (removed in GNOME 51; use CSS spacing)`
        );
    }
});

test('St.Label uses clutter_text.line_wrap, never direct property', () => {
    for (const file of SHELL_MODULES) {
        assert.doesNotMatch(
            read(file),
            /(?<!clutter_text)\.line_wrap\b/,
            `${file} sets line_wrap directly on St actor instead of clutter_text`
        );
    }
});
