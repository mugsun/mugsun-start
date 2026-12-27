#!/usr/bin/env node
import { runCli } from './runner.js';

process.on('SIGINT', () => {
  process.exit(130);
});

const exitCode = await runCli(process.argv.slice(2));
process.exitCode = exitCode;
