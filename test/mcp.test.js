import test from 'node:test';
import assert from 'node:assert/strict';
import { MCP_TOOLS, handleMcpRequest } from '../mcp-server.js';

test('MCP initialize returns valid protocolVersion and serverInfo', async () => {
  const res = await handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(res.id, 1);
  assert.equal(res.result.serverInfo.name, 'orbit-escrow-stellar-mcp');
  assert.equal(res.result.protocolVersion, '2024-11-05');
});

test('MCP tools/list exposes all 9 Stellar Escrow v3.3 agent tools including x402', async () => {
  const res = await handleMcpRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(res.result.tools.length, MCP_TOOLS.length);
  assert.equal(res.result.tools.length, 9);
  const names = res.result.tools.map((t) => t.name);
  assert.ok(names.includes('stellar_bootstrap_workspace'));
  assert.ok(names.includes('stellar_deploy_escrow_vault'));
  assert.ok(names.includes('stellar_run_redteam_attack'));
  assert.ok(names.includes('stellar_prepare_partial_settlement'));
  assert.ok(names.includes('stellar_audit_github_and_settle'));
  assert.ok(names.includes('stellar_execute_recovery'));
  assert.ok(names.includes('stellar_feebump_usdc_cashout'));
  assert.ok(names.includes('stellar_get_vault_state'));
  assert.ok(names.includes('stellar_x402_paid_audit'));
});

test('MCP tools/call stellar_get_vault_state and stellar_x402_paid_audit return structured JSON', async () => {
  const res = await handleMcpRequest({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'stellar_get_vault_state', arguments: {} }
  });
  assert.equal(res.id, 3);
  const parsed = JSON.parse(res.result.content[0].text);
  assert.equal(typeof parsed.hasWorkspace, 'boolean');
  assert.equal(typeof parsed.escrowsCount, 'number');

  const x402Res = await handleMcpRequest({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'stellar_x402_paid_audit', arguments: {} }
  });
  const x402Parsed = JSON.parse(x402Res.result.content[0].text);
  assert.equal(x402Parsed.httpStatus, 402);
  assert.equal(x402Parsed.x402.scheme, 'stellar-testnet-usdc');
});
