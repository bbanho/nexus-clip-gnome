// GJS HTTP adapter for led-vibe-engine's local REST API.
//
// Fire-and-forget with a short timeout (2s) so an offline LED daemon can never
// block GNOME Shell or slow down clipboard actions.

import Soup from 'gi://Soup?version=3.0';
import GLib from 'gi://GLib';

import { normalizeLedEndpoint } from './led-core.js';

let sharedSession = null;

function getSession() {
    if (!sharedSession) {
        sharedSession = new Soup.Session();
        sharedSession.timeout = 2;
    }
    return sharedSession;
}

/**
 * Send an asynchronous LED ping (`POST /api/v1/ping` with `{"color": "..."}`).
 * Rejections are absorbed safely because LED feedback is strictly best-effort.
 */
export function sendLedPing({ endpoint, color = 'green' } = {}) {
    const url = normalizeLedEndpoint(endpoint);
    const session = getSession();
    const message = Soup.Message.new('POST', url);
    if (!message)
        return;

    const payload = JSON.stringify({ color: String(color || 'green') });
    const bytes = new GLib.Bytes(new TextEncoder().encode(payload));
    message.set_request_body_from_bytes('application/json', bytes);

    session.send_and_read_async(
        message,
        GLib.PRIORITY_LOW,
        null,
        (sender, result) => {
            try {
                sender.send_and_read_finish(result);
            } catch (_error) {
                // LED daemon may be stopped; ignore silently so shell stays quiet.
                void _error;
            }
        }
    );
}
