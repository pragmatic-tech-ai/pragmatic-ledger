#!/usr/bin/env node
import { LedgerComponentCli } from '../config/ledger-component-cli.js'

process.exitCode = LedgerComponentCli.Run(process.argv.slice(2), { Out: line => console.log(line), Err: line => console.error(line) })
