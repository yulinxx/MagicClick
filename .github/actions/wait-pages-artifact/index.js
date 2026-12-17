// 等待本次 job 上传的 github-pages artifact 在 Actions Results artifact 服务中可见。
//
// deploy-pages@v4 内部通过 @actions/artifact 的 Twirp API（ListArtifacts）按名称查找产物；
// 它和 REST API /actions/runs/{id}/artifacts 的可见时机不同，只轮询 REST 仍可能误报
// “No artifacts named github-pages”。这里直接轮询同一个 Twirp 接口。
//
// 该脚本作为 node action 运行，因此可以拿到 runner 只注入给 JS action 的环境变量：
// ACTIONS_RUNTIME_TOKEN（JWT，scp 含 Actions.Results:<run>:<job>）与 ACTIONS_RESULTS_URL。

'use strict';

function parseBackendIds(runtimeToken) {
    const parts = String(runtimeToken || '').split('.');
    if (parts.length < 2) throw new Error('ACTIONS_RUNTIME_TOKEN is not a JWT');
    let payload;
    try {
        payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    } catch (error) {
        throw new Error(`ACTIONS_RUNTIME_TOKEN payload is invalid: ${error.message}`);
    }
    for (const scope of String(payload.scp || '').split(' ')) {
        const scopeParts = scope.split(':');
        if (scopeParts[0] === 'Actions.Results' && scopeParts.length === 3) {
            return {
                workflowRunBackendId: scopeParts[1],
                workflowJobRunBackendId: scopeParts[2]
            };
        }
    }
    throw new Error('ACTIONS_RUNTIME_TOKEN is missing the Actions.Results scope');
}

function listArtifactsUrl(resultsUrl) {
    return new URL(
        '/twirp/github.actions.results.api.v1.ArtifactService/ListArtifacts',
        resultsUrl
    ).href;
}

async function listArtifacts({ resultsUrl, runtimeToken, backendIds, fetchImpl = fetch }) {
    const response = await fetchImpl(listArtifactsUrl(resultsUrl), {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${runtimeToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json'
        },
        body: JSON.stringify(backendIds)
    });
    if (!response.ok) throw new Error(`ListArtifacts HTTP ${response.status}`);
    const data = await response.json();
    return Array.isArray(data.artifacts) ? data.artifacts : [];
}

async function waitForPagesArtifact({
    resultsUrl,
    runtimeToken,
    artifactName = 'github-pages',
    attempts = 90,
    delayMs = 2000,
    fetchImpl = fetch,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    onAttempt = () => {}
}) {
    const backendIds = parseBackendIds(runtimeToken);
    let lastError = null;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
        try {
            const artifacts = await listArtifacts({ resultsUrl, runtimeToken, backendIds, fetchImpl });
            const found = artifacts.some((artifact) => artifact && artifact.name === artifactName);
            onAttempt({ attempt, count: artifacts.length, found, error: null });
            if (found) return { found: true, attempt, artifacts };
            lastError = null;
        } catch (error) {
            lastError = error;
            onAttempt({ attempt, count: 0, found: false, error });
        }
        if (attempt < attempts) await sleep(delayMs);
    }
    const suffix = lastError ? ` (last error: ${lastError.message})` : '';
    throw new Error(`artifact "${artifactName}" not visible after ${attempts} attempts${suffix}`);
}

async function main() {
    const resultsUrl = process.env.ACTIONS_RESULTS_URL;
    const runtimeToken = process.env.ACTIONS_RUNTIME_TOKEN;
    const artifactName = process.env.INPUT_NAME || 'github-pages';
    const attempts = Number(process.env.INPUT_ATTEMPTS || 90);
    const delayMs = Number(process.env.INPUT_DELAY_MS || 2000);
    if (!resultsUrl || !runtimeToken) {
        console.error('::error::ACTIONS_RESULTS_URL / ACTIONS_RUNTIME_TOKEN 不可用；该步骤必须作为 node action 运行');
        process.exitCode = 1;
        return;
    }
    try {
        const result = await waitForPagesArtifact({
            resultsUrl,
            runtimeToken,
            artifactName,
            attempts,
            delayMs,
            onAttempt: ({ attempt, count, found, error }) => {
                if (found) {
                    console.log(`attempt ${attempt}/${attempts}: "${artifactName}" visible (${count} artifact(s) listed)`);
                } else if (error) {
                    console.log(`attempt ${attempt}/${attempts}: ListArtifacts failed: ${error.message}`);
                } else {
                    console.log(`attempt ${attempt}/${attempts}: ${count} artifact(s) listed, waiting for "${artifactName}"`);
                }
            }
        });
        console.log(`"${artifactName}" ready on attempt ${result.attempt}`);
    } catch (error) {
        console.error(`::error::${error.message}`);
        process.exitCode = 1;
    }
}

if (require.main === module) main();

module.exports = {
    parseBackendIds,
    listArtifactsUrl,
    listArtifacts,
    waitForPagesArtifact
};
