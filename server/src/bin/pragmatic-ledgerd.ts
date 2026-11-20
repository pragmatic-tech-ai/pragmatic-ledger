#!/usr/bin/env node
import { LedgerDaemon } from '../host/ledger-daemon.js'

process.exitCode = await LedgerDaemon.Run(process.env)
