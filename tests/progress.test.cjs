const assert = require('node:assert/strict')
const { test } = require('node:test')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { openProgress } = require('../electron/progress.cjs')

test('Windows helper sends status to the desktop without exposing arbitrary messages', {
  skip: process.platform !== 'win32', timeout: 15000
}, async () => {
  const stages = []
  const pipe = await openProgress(stage => stages.push(stage))
  try {
    await promisify(execFile)('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
      `$ErrorActionPreference = 'Stop'
       [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
       . .\\windows\\progress.ps1
       Connect-Progress '${pipe.name}'
       if (!$script:progressWriter) { throw $Error[0].Exception }
       Send-Stage 'checking'
       Send-Stage 'unknown'
       Send-Stage 'route-add'
       Send-Stage 'verifying'
       Send-Stage 'confirming'
       Send-Stage 'restoring'
       $script:progressWriter.Dispose()`
    ], { windowsHide: true })
    assert.deepEqual(stages, ['checking', 'route-add', 'verifying', 'confirming', 'restoring'])
  } finally { pipe.close() }
})
