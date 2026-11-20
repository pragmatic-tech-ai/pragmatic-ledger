#!/usr/bin/env node
import { PaddleSmokeCommand } from '../cli/paddle-smoke-command.js'

/** The `pragmatic-paddle-smoke` entry point: runs the smoke command on the process arguments. */
class PaddleSmokeProgram
{
    private static readonly SkippedArguments = 2

    public static async Main(): Promise<void>
    {
        const command = new PaddleSmokeCommand(text => { process.stdout.write(text) })
        process.exitCode = await command.Run(process.argv.slice(PaddleSmokeProgram.SkippedArguments))
    }
}

await PaddleSmokeProgram.Main()
