// The "LLM settings" and "Call LLM" workflow nodes, shared by the build scripts so the provider
// is defined once. OpenAI-compatible chat completions; the key lives in the n8n credential "LLM".

const SWITCH_NOTE = 'To switch LLM provider change base_url and model here, then put the new key in the n8n credential "LLM" '
  + '(Header Auth: name Authorization, value Bearer <key>). Nothing else changes. '
  + 'Gemini: base_url https://generativelanguage.googleapis.com/v1beta/openai/ , model gemini-3.5-flash-lite. '
  + 'DeepSeek: base_url https://api.deepseek.com , model deepseek-flash (use_json_mode true is optional). '
  + 'pause_seconds is the wait before each LLM call; raise it if you see HTTP 429.';

function llmSettingsNode(id, position, extra = [], note = SWITCH_NOTE) {
  return {
    id, name: 'LLM settings', type: 'n8n-nodes-base.set', typeVersion: 3.4, position,
    parameters: {
      assignments: { assignments: [
        { id: 'a1', name: 'base_url', type: 'string', value: 'https://generativelanguage.googleapis.com/v1beta/openai/' },
        { id: 'a2', name: 'model', type: 'string', value: 'gemini-3.5-flash-lite' },
        { id: 'a3', name: 'use_json_mode', type: 'boolean', value: false },
        { id: 'a4', name: 'pause_seconds', type: 'number', value: 10 },
        ...extra,
        { id: 'a6', name: 'note', type: 'string', value: note },
      ] },
      includeOtherFields: false, options: {},
    },
  };
}

// Sends $json.llm_request. Built-in retry covers HTTP 429 and 5xx. n8n caps the wait between tries
// at 5 s (5 tries max); pause_seconds keeps the request rate low enough that this is rarely needed.
function callLlmNode(id, position) {
  return {
    id, name: 'Call LLM', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position,
    retryOnFail: true, maxTries: 5, waitBetweenTries: 5000,
    onError: 'continueRegularOutput', // after the retries the row is skipped, the run continues
    credentials: { httpHeaderAuth: { id: 'ftp0dyqMFjQFnJm0', name: 'LLM' } },
    parameters: {
      method: 'POST',
      url: "={{ $('LLM settings').first().json.base_url.replace(/\\/+$/, '') + '/chat/completions' }}",
      authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.llm_request) }}',
      options: { timeout: 90000 },
    },
  };
}

module.exports = { SWITCH_NOTE, llmSettingsNode, callLlmNode };
