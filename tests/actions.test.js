// Runtime regression tests for extension/extension.js, extension/lib/actions.js,
// and extension/lib/hud.js using Node's module.registerHooks to stub GJS/Shell
// imports (gi://*, resource:///*) in-process.

import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerHooks } from 'node:module';

const testEnv = {
    dataDir: '',
    clipboard: '',
    clipboardWrites: [],
    notifications: [],
    keybindings: new Map(),
    stageFocus: null,
    chatHandler: async () => ({ choices: [{ message: { content: 'texto enriquecido' } }] }),
    lastCombinePicker: null,
    lastCommandBar: null,
    lastStackView: null,
    timers: new Map(),
    nextTimerId: 1,
};

function makeActor(kind, props = {}) {
    const handlers = new Map();
    const actor = {
        _kind: kind,
        _destroyed: false,
        _children: [],
        _props: { ...props },
        visible: props.visible ?? true,
        style: props.style ?? '',
        text: props.text ?? '',
        label: props.label ?? '',
        clutter_text: { line_wrap: false },
        add_child(child) {
            if (actor._destroyed)
                throw new Error(`${kind} destroyed`);
            actor._children.push(child);
        },
        set_child(child) {
            if (actor._destroyed)
                throw new Error(`${kind} destroyed`);
            actor._children = child ? [child] : [];
        },
        destroy_all_children() {
            for (const c of actor._children)
                c.destroy?.();
            actor._children = [];
        },
        destroy() {
            if (actor._destroyed)
                return;
            actor._destroyed = true;
            for (const c of actor._children)
                c.destroy?.();
            actor._children = [];
        },
        set_text(val) {
            if (actor._destroyed)
                throw new Error(`Cannot call set_text on destroyed ${kind}`);
            actor.text = String(val ?? '');
        },
        get_text() {
            if (actor._destroyed)
                throw new Error(`Cannot call get_text on destroyed ${kind}`);
            return actor.text;
        },
        set_label(val) {
            if (actor._destroyed)
                throw new Error(`Cannot call set_label on destroyed ${kind}`);
            actor.label = String(val ?? '');
        },
        set_style(val) {
            if (actor._destroyed)
                throw new Error(`Cannot call set_style on destroyed ${kind}`);
            actor.style = String(val ?? '');
        },
        set_width() {},
        set_size() {},
        set_position() {},
        connect(sig, cb) {
            if (!handlers.has(sig))
                handlers.set(sig, []);
            handlers.get(sig).push(cb);
            return handlers.get(sig).length;
        },
        emit(sig, ...args) {
            for (const cb of handlers.get(sig) ?? []) {
                const res = cb(actor, ...args);
                if (res === true)
                    return res;
            }
            return false;
        },
    };
    return actor;
}

function makeStubModules() {
    const GLib = {
        PRIORITY_DEFAULT: 0,
        PRIORITY_DEFAULT_IDLE: 200,
        SOURCE_REMOVE: false,
        Bytes: class Bytes {
            constructor(data) {
                this._data = data instanceof Uint8Array ? data : new Uint8Array(data ?? []);
            }
            get_data() {
                return this._data;
            }
        },
        build_filenamev: parts => path.join(...parts),
        mkdir_with_parents: dir => {
            fs.mkdirSync(dir, { recursive: true });
            return 0;
        },
        file_get_contents: filePath => {
            if (!fs.existsSync(filePath))
                return [false, new Uint8Array()];
            return [true, new Uint8Array(fs.readFileSync(filePath))];
        },
        file_set_contents: (filePath, data) => {
            fs.mkdirSync(path.dirname(filePath), { recursive: true });
            fs.writeFileSync(filePath, data);
            return true;
        },
        getenv: name => (name === 'NEXUS_CLIP_DATA_DIR' ? testEnv.dataDir : process.env[name] ?? null),
        get_home_dir: () => os.homedir(),
        dir_make_tmp: prefix => fs.mkdtempSync(path.join(os.tmpdir(), prefix.replace(/X+$/, ''))),
        timeout_add_seconds: (_prio, _sec, cb) => {
            const id = testEnv.nextTimerId++;
            testEnv.timers.set(id, cb);
            return id;
        },
        idle_add: (_prio, cb) => {
            cb();
            return testEnv.nextTimerId++;
        },
        source_remove: id => {
            testEnv.timers.delete(id);
            return true;
        },
    };

    const Gio = {
        FileCreateFlags: { NONE: 0 },
        Cancellable: class Cancellable {
            constructor() {
                this.cancelled = false;
            }
            cancel() {
                this.cancelled = true;
            }
        },
        File: {
            new_for_path: filePath => ({
                append_to: () => ({
                    write_all: bytes => {
                        fs.mkdirSync(path.dirname(filePath), { recursive: true });
                        fs.appendFileSync(filePath, Buffer.from(bytes));
                    },
                    close: () => {},
                }),
            }),
        },
    };

    const Clutter = {
        BinLayout: class BinLayout {},
        Orientation: { HORIZONTAL: 0, VERTICAL: 1 },
        ActorAlign: { CENTER: 1, END: 2 },
        ModifierType: { SHIFT_MASK: 1, CONTROL_MASK: 4 },
        ScrollDirection: { UP: 0, DOWN: 1 },
        EVENT_STOP: true,
        EVENT_PROPAGATE: false,
        KEY_Escape: 0xff1b,
        KEY_Up: 0xff52,
        KEY_Down: 0xff54,
        KEY_Left: 0xff51,
        KEY_Right: 0xff53,
        KEY_Tab: 0xff09,
        KEY_ISO_Left_Tab: 0xfe20,
        KEY_Return: 0xff0d,
        KEY_KP_Enter: 0xff8d,
        KEY_Delete: 0xffff,
        KEY_BackSpace: 0xff08,
        KEY_1: 0x31,
        KEY_4: 0x34,
        KEY_k: 0x6b,
        KEY_j: 0x6a,
        KEY_r: 0x72,
        KEY_q: 0x71,
        KEY_slash: 0x2f,
    };

    const St = {
        ClipboardType: { CLIPBOARD: 0 },
        PolicyType: { NEVER: 0, AUTOMATIC: 1 },
        Clipboard: {
            get_default: () => ({
                get_text: (_type, cb) => cb(null, testEnv.clipboard),
                set_text: (_type, text) => {
                    testEnv.clipboard = text;
                    testEnv.clipboardWrites.push(text);
                },
            }),
        },
        BoxLayout: class BoxLayout {
            constructor(props) {
                const actor = makeActor('BoxLayout', props);
                if (props?.hint_text !== undefined)
                    actor.hint_text = props.hint_text;
                return actor;
            }
        },
        Label: class Label {
            constructor(props) {
                return makeActor('Label', props);
            }
        },
        Widget: class Widget {
            constructor(props) {
                return makeActor('Widget', props);
            }
        },
        Bin: class Bin {
            constructor(props) {
                return makeActor('Bin', props);
            }
        },
        Button: class Button {
            constructor(props) {
                return makeActor('Button', props);
            }
        },
        Entry: class Entry {
            constructor(props) {
                return makeActor('Entry', props);
            }
        },
        ScrollView: class ScrollView {
            constructor(props) {
                const actor = makeActor('ScrollView', props);
                actor.vadjustment = { value: 0, upper: 100, page_size: 50 };
                return actor;
            }
        },
    };

    const Soup = {
        Message: {
            new: (method, endpoint) => {
                const headers = [];
                let body = null;
                let status = 200;
                let reason = 'OK';
                return {
                    method,
                    endpoint,
                    request_headers: {
                        append: (k, v) => headers.push([k, v]),
                    },
                    set_request_body_from_bytes: (_ct, bytes) => {
                        body = JSON.parse(new TextDecoder().decode(bytes.get_data()));
                    },
                    _getBody: () => body,
                    _setStatus: (code, text = 'OK') => {
                        status = code;
                        reason = text;
                    },
                    get_status: () => status,
                    get_reason_phrase: () => reason,
                };
            },
        },
        Session: class Session {
            send_and_read_async(message, _prio, _cancellable, cb) {
                Promise.resolve()
                    .then(() => testEnv.chatHandler(message._getBody(), message))
                    .then(
                        payload => {
                            const encoded = new TextEncoder().encode(JSON.stringify(payload));
                            cb(
                                { send_and_read_finish: () => new GLib.Bytes(encoded) },
                                {}
                            );
                        },
                        err => {
                            cb(
                                {
                                    send_and_read_finish: () => {
                                        throw err;
                                    },
                                },
                                {}
                            );
                        }
                    );
            }
        },
    };

    const Meta = {
        KeyBindingFlags: { IGNORE_AUTOREPEAT: 1 },
    };

    const Shell = {
        ActionMode: { NORMAL: 1, OVERVIEW: 2, POPUP: 4 },
    };

    const Main = {
        layoutManager: {
            primaryMonitor: { x: 0, y: 0, width: 1920, height: 1080 },
        },
        uiGroup: {
            add_child: actor => {
                if (actor._kind === 'BoxLayout' && actor._children?.some(c => c.text?.includes('scroll/')))
                    testEnv.lastCombinePicker = actor;
            },
        },
        notify: (title, body) => testEnv.notifications.push({ title, body }),
        wm: {
            addKeybinding: (name, _settings, _flags, _mode, handler) => {
                testEnv.keybindings.set(name, handler);
            },
            removeKeybinding: name => {
                testEnv.keybindings.delete(name);
            },
        },
    };

    class Extension {
        getSettings() {
            return testEnv.currentSettings;
        }
    }

    return {
        'gi://GLib': GLib,
        'gi://Gio': Gio,
        'gi://St': St,
        'gi://Clutter': Clutter,
        'gi://Soup?version=3.0': Soup,
        'gi://Meta': Meta,
        'gi://Shell': Shell,
        'resource:///org/gnome/shell/ui/main.js': Main,
        'resource:///org/gnome/shell/extensions/extension.js': { Extension },
    };
}

globalThis.__nexusTestMocks = makeStubModules();
globalThis.global = {
    stage: {
        get_key_focus: () => testEnv.stageFocus,
        set_key_focus: actor => {
            testEnv.stageFocus = actor;
        },
    },
};
globalThis.logError = () => {};

registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier in globalThis.__nexusTestMocks) {
            return {
                url: `nexus-mock://${encodeURIComponent(specifier)}`,
                shortCircuit: true,
            };
        }
        return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
        if (url.startsWith('nexus-mock://')) {
            const spec = decodeURIComponent(url.slice('nexus-mock://'.length));
            if (spec === 'resource:///org/gnome/shell/ui/main.js' ||
                spec === 'resource:///org/gnome/shell/extensions/extension.js') {
                const mod = globalThis.__nexusTestMocks[spec];
                const keys = Object.keys(mod);
                const exports = keys
                    .map(k => `export const ${k} = globalThis.__nexusTestMocks[${JSON.stringify(spec)}][${JSON.stringify(k)}];`)
                    .join('\n');
                return { format: 'module', source: exports, shortCircuit: true };
            }
            return {
                format: 'module',
                source: `export default globalThis.__nexusTestMocks[${JSON.stringify(spec)}];`,
                shortCircuit: true,
            };
        }
        return nextLoad(url, context);
    },
});

function createFakeSettings(overrides = {}) {
    const data = {
        shortcuts: '',
        presets: '{}',
        'command-accel': '<Super>semicolon',
        'hotkey-command': [],
        'api-endpoint': 'http://localhost:8010/v1/chat/completions',
        'model-name': 'gemini-2.5-flash',
        'api-key': 'test-key',
        stream: false,
        'request-timeout': 30,
        'notify-level': 'errors',
        'status-chip': true,
        'status-seconds': 4,
        'history-limit': 200,
        'queue-badge': true,
        'queue-auto': true,
        ...overrides,
    };
    const connections = [];
    return {
        data,
        get_string: k => String(data[k] ?? ''),
        set_string: (k, v) => {
            data[k] = String(v);
        },
        get_boolean: k => Boolean(data[k]),
        get_int: k => Number(data[k] ?? 0),
        get_strv: k => (Array.isArray(data[k]) ? [...data[k]] : []),
        set_strv: (k, v) => {
            data[k] = [...v];
        },
        connectObject(sig, cb, owner) {
            connections.push({ sig, cb, owner });
        },
        disconnectObject(owner) {
            for (let i = connections.length - 1; i >= 0; i--) {
                if (connections[i].owner === owner)
                    connections.splice(i, 1);
            }
        },
    };
}

function flushAsync(ms = 20) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

let tempRoot;

before(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-clip-actions-test-'));
});

after(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
});

beforeEach(t => {
    testEnv.dataDir = path.join(tempRoot, t.name.replace(/[^a-zA-Z0-9_-]/g, '_'));
    fs.mkdirSync(testEnv.dataDir, { recursive: true });
    testEnv.clipboard = '';
    testEnv.clipboardWrites = [];
    testEnv.notifications = [];
    testEnv.keybindings.clear();
    testEnv.stageFocus = null;
    testEnv.lastCombinePicker = null;
    testEnv.timers.clear();
    testEnv.chatHandler = async () => ({
        choices: [{ message: { content: 'texto enriquecido' } }],
    });
});

test('NexusClipExtension enable, disable, and re-enable without ReferenceError or disposed queueBadge', async () => {
    const { default: NexusClipExtension } = await import('../extension/extension.js');
    const settings = createFakeSettings();
    testEnv.currentSettings = settings;

    const ext = new NexusClipExtension();
    ext.enable();
    assert.ok(testEnv.keybindings.has('hotkey-command'));
    assert.ok(testEnv.keybindings.has('hotkey-slot-0'));

    ext.disable();
    assert.equal(testEnv.keybindings.size, 0);

    // Re-enabling after disable() (screen lock/unlock) must recreate queueBadge cleanly.
    ext.enable();
    assert.ok(testEnv.keybindings.has('hotkey-command'));
    ext.disable();
});

test('createActions opens HUD and executes tape-collect without prompt (B-01: no clipboard write)', async () => {
    const { createActions } = await import('../extension/lib/actions.js');
    const store = await import('../extension/lib/store.js');
    const { closeAllOverlays } = await import('../extension/lib/hud.js');

    const settings = createFakeSettings();
    const actions = createActions({ settings });

    testEnv.clipboard = 'entrada crua sem prompt';
    actions.runShortcut({
        id: 'sc_collect',
        label: 'Fita: coletar',
        accel: '<Super>c',
        mode: 'tape-collect',
        prompt: '',
    });
    await flushAsync();

    assert.deepEqual(testEnv.clipboardWrites, []);
    const tape = store.loadTape();
    assert.ok(tape.cursor);
    assert.equal(tape.cursor.raw, 'entrada crua sem prompt');
    assert.equal(tape.cursor.enriched, 'entrada crua sem prompt');
    assert.equal(tape.cursor.status, 'ready');

    // Opening HUD exercises hudData() without ReferenceError.
    actions.runShortcut({ id: 'sc_show', label: 'HUD', accel: '', mode: 'show', prompt: '' });
    closeAllOverlays();
    actions.destroy();
});

test('tape-collect enriches with FIFO prompt, consumes queue, logs history, and leaves system clipboard untouched', async () => {
    const { createActions } = await import('../extension/lib/actions.js');
    const store = await import('../extension/lib/store.js');

    store.saveFifo(null, store.enqueue(store.emptyState(), 'Melhore o texto.', { label: 'Melhorar' }));
    let seenMessages = null;
    testEnv.chatHandler = async body => {
        seenMessages = body.messages;
        return { choices: [{ message: { content: 'Texto melhorado pela IA.' } }] };
    };

    const settings = createFakeSettings();
    const actions = createActions({ settings });
    testEnv.clipboard = 'rascunho inicial';

    actions.runShortcut({
        id: 'sc_collect',
        label: 'Fita: coletar',
        accel: '<Super>c',
        mode: 'tape-collect',
        prompt: '',
    });
    await flushAsync();

    assert.deepEqual(testEnv.clipboardWrites, []);
    assert.equal(seenMessages[0].content, 'Melhore o texto.');
    assert.equal(seenMessages[1].content, 'rascunho inicial');

    const tape = store.loadTape();
    assert.equal(tape.cursor.status, 'ready');
    assert.equal(tape.cursor.enriched, 'Texto melhorado pela IA.');
    assert.equal(store.loadFifo().items.length, 0);

    const history = store.loadHistory();
    assert.equal(history.length, 1);
    assert.equal(history[0].text, 'Texto melhorado pela IA.');
    assert.equal(history[0].mode, 'tape-collect');

    actions.destroy();
});

test('tape-deposit exports enriched slot and double-tap flips wave direction', async () => {
    const { createActions } = await import('../extension/lib/actions.js');
    const store = await import('../extension/lib/store.js');
    const { appendSlot, emptyTape, setSlotResult } = await import('../extension/lib/tape-core.js');

    let tape = appendSlot(emptyTape(), 'raw-1').tape;
    tape = setSlotResult(tape, tape.cursor.id, 'enriched-1');
    const second = appendSlot(tape, 'raw-2');
    tape = setSlotResult(second.tape, second.slot.id, 'enriched-2');
    store.saveTape(null, tape);

    const settings = createFakeSettings();
    const actions = createActions({ settings });

    // Single tap: exports enriched-1 and advances cursor to slot 2 (dir stays fwd).
    actions.runShortcut({
        id: 'sc_deposit',
        label: 'Fita: depositar',
        accel: '<Super>v',
        mode: 'tape-deposit',
        prompt: '',
    });
    await flushAsync();
    assert.deepEqual(testEnv.clipboardWrites, ['enriched-1']);
    assert.equal(store.loadTape().cursor.raw, 'raw-2');
    assert.equal(store.loadTape().dir, 'fwd');

    // Wait past double-tap window (320ms) before testing a fresh double-tap.
    await flushAsync(350);

    const depositShortcut = {
        id: 'sc_deposit',
        label: 'Fita: depositar',
        accel: '<Super>v',
        mode: 'tape-deposit',
        prompt: '',
    };
    actions.runShortcut(depositShortcut);
    actions.runShortcut(depositShortcut);
    await flushAsync();

    assert.equal(store.loadTape().dir, 'rev');
    actions.destroy();
});

test('double-tap tape-collect triggers RPN combine picker, calls model, and unfolds cleanly', async () => {
    const { createActions } = await import('../extension/lib/actions.js');
    const store = await import('../extension/lib/store.js');
    const { appendSlot, emptyTape, moveCursor, setSlotResult } = await import('../extension/lib/tape-core.js');
    const { closeAllOverlays } = await import('../extension/lib/hud.js');

    let tape = appendSlot(emptyTape(), 'A-raw').tape;
    tape = setSlotResult(tape, tape.cursor.id, 'A-ready');
    const second = appendSlot(tape, 'B-raw');
    tape = setSlotResult(second.tape, second.slot.id, 'B-ready');
    tape = moveCursor(tape, 1);
    store.saveTape(null, tape);

    testEnv.chatHandler = async () => ({
        choices: [{ message: { content: 'A+B combinado' } }],
    });

    const settings = createFakeSettings();
    const actions = createActions({ settings });

    const collectShortcut = {
        id: 'sc_collect',
        label: 'Fita: coletar',
        accel: '<Super>c',
        mode: 'tape-collect',
        prompt: 'Ajuste',
    };
    // First tap runs normal collect; second tap within 320ms opens RPN combine picker.
    actions.runShortcut(collectShortcut);
    await flushAsync();
    actions.runShortcut(collectShortcut);

    assert.ok(testEnv.lastCombinePicker, 'combine picker should open on double-tap');

    // Simulate pressing 'd' (diff op) on the combine picker overlay.
    const Clutter = globalThis.__nexusTestMocks['gi://Clutter'];
    testEnv.lastCombinePicker.emit('key-press-event', {
        get_key_symbol: () => 'd'.charCodeAt(0),
        get_state: () => 0,
    });
    assert.equal(Clutter.EVENT_STOP, true);

    await flushAsync();

    const combinedTape = store.loadTape();
    assert.equal(combinedTape.cursor.op, 'diff');
    assert.equal(combinedTape.cursor.status, 'ready');
    assert.equal(combinedTape.cursor.enriched, 'A+B combinado');
    assert.deepEqual(testEnv.clipboardWrites, [], 'combine must not touch system clipboard');

    // Unfold restores the previous two slots.
    actions.runShortcut({
        id: 'sc_unfold',
        label: 'Desfazer dobra',
        accel: '<Alt><Super>z',
        mode: 'tape-unfold',
        prompt: '',
    });
    await flushAsync();
    const unfolded = store.loadTape();
    assert.equal(unfolded.cursor.enriched, 'B-ready');
    assert.equal(unfolded.left[unfolded.left.length - 1].enriched, 'A-ready');

    closeAllOverlays();
    actions.destroy();
});
