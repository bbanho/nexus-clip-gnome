// PURE internal modular API for Nexus Clip.
//
// Establishes a uniform lifecycle + event contract so capabilities (LED
// feedback, gateway diagnostics, future RPN/tape plugins) plug into the
// extension without bloating `actions.js`.
//
// No gi:// imports and no Node builtins: exercised by `node --test` and GJS.

/**
 * Create an isolated module registry with safe event dispatch.
 *
 * Module contract:
 *   {
 *     id: string,           // unique identifier (e.g. 'led-feedback', 'rpn')
 *     kind?: string,        // 'feedback' | 'transport' | 'transform' | 'ui'
 *     version?: string,     // semver-like label
 *     enabled?: boolean,    // default true
 *     init?(ctx): void,
 *     onEvent?(event, payload, ctx): void,
 *     commands?: Record<string, Function>,
 *     destroy?(): void,
 *   }
 */
export function createModuleRegistry({ onModuleError = null, context = {} } = {}) {
    const modules = new Map();

    function safeCall(id, phase, fn) {
        try {
            return fn();
        } catch (error) {
            if (typeof onModuleError === 'function')
                onModuleError({ id, phase, error });
            return undefined;
        }
    }

    function register(def) {
        if (!def || typeof def.id !== 'string' || !def.id.trim())
            throw new Error('Module definition requires a non-empty string id');
        const id = def.id.trim();
        if (modules.has(id))
            throw new Error(`Module already registered: ${id}`);

        const entry = {
            id,
            kind: String(def.kind ?? 'generic'),
            version: String(def.version ?? '1.0.0'),
            enabled: def.enabled !== false,
            commands: def.commands && typeof def.commands === 'object' ? { ...def.commands } : {},
            onEvent: typeof def.onEvent === 'function' ? def.onEvent : null,
            destroy: typeof def.destroy === 'function' ? def.destroy : null,
        };
        modules.set(id, entry);

        if (typeof def.init === 'function')
            safeCall(id, 'init', () => def.init(context));

        return entry;
    }

    function unregister(id) {
        const entry = modules.get(id);
        if (!entry)
            return false;
        if (entry.destroy)
            safeCall(id, 'destroy', () => entry.destroy());
        modules.delete(id);
        return true;
    }

    function setEnabled(id, enabled) {
        const entry = modules.get(id);
        if (!entry)
            return false;
        entry.enabled = Boolean(enabled);
        return true;
    }

    function get(id) {
        return modules.get(id) ?? null;
    }

    function list() {
        return [...modules.values()].map(entry => ({
            id: entry.id,
            kind: entry.kind,
            version: entry.version,
            enabled: entry.enabled,
            commands: Object.keys(entry.commands),
        }));
    }

    function emit(event, payload = {}) {
        let delivered = 0;
        for (const entry of modules.values()) {
            if (!entry.enabled || !entry.onEvent)
                continue;
            safeCall(entry.id, `event:${event}`, () => entry.onEvent(event, payload, context));
            delivered++;
        }
        return delivered;
    }

    function invoke(moduleId, commandName, ...args) {
        const entry = modules.get(moduleId);
        if (!entry || !entry.enabled)
            throw new Error(`Module unavailable: ${moduleId}`);
        const fn = entry.commands[commandName];
        if (typeof fn !== 'function')
            throw new Error(`Unknown command ${moduleId}.${commandName}`);
        return fn(...args);
    }

    function destroyAll() {
        for (const id of [...modules.keys()])
            unregister(id);
    }

    return {
        register,
        unregister,
        setEnabled,
        get,
        list,
        emit,
        invoke,
        destroyAll,
    };
}
