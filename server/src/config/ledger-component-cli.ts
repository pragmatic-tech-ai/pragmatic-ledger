import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { LedgerComponent } from './ledger-component.js'

export interface CliOutput
{
    Out(line: string): void
    Err(line: string): void
}

/**
 * Emits the ledger's component descriptor, from the descriptor class (so it cannot drift from the code):
 * - `digest`: prints the descriptor's content digest (the image label value, known before the image build starts);
 * - `emit --out <file> [--digest <sha256:...>]`: writes the canonical JSON the digest covers, refusing when a given
 *   digest is not the descriptor's (so the label an image carries and its /pragmatic/component.json agree).
 */
export class LedgerComponentCli
{
    public static readonly LabelName = 'ai.pragmatic-tech.component.digest'
    public static readonly InImagePath = '/pragmatic/component.json'
    private static readonly CommandDigest = 'digest'
    private static readonly CommandEmit = 'emit'
    private static readonly FlagOut = '--out'
    private static readonly FlagDigest = '--digest'
    private static readonly Usage = 'Usage: pragmatic-ledger-component digest | emit --out <file> [--digest <sha256:...>]'
    private static readonly MismatchPrefix = 'component descriptor digest mismatch: built '
    private static readonly MismatchInfix = ', expected '
    private static readonly Utf8 = 'utf8'
    private static readonly Separator = ' '
    private static readonly Ok = 0
    private static readonly Failed = 1
    private static readonly UsageFailed = 2

    public static Run(argv: readonly string[], output: CliOutput): number
    {
        const C = LedgerComponentCli
        const descriptor = LedgerComponent.Descriptor()
        const digest = descriptor.ContentDigest()
        if (argv.length === 1 && argv[0] === C.CommandDigest)
        {
            output.Out(digest)
            return C.Ok
        }
        if (argv[0] !== C.CommandEmit)
        {
            output.Err(C.Usage)
            return C.UsageFailed
        }
        const flags = C.Flags(argv.slice(1))
        const out = flags?.get(C.FlagOut)
        if (flags === null || out === undefined)
        {
            output.Err(C.Usage)
            return C.UsageFailed
        }
        const expected = flags.get(C.FlagDigest)
        if (expected !== undefined && expected !== digest)
        {
            output.Err(C.MismatchPrefix + digest + C.MismatchInfix + expected)
            return C.Failed
        }
        mkdirSync(dirname(out), { recursive: true })
        writeFileSync(out, descriptor.ToCanonicalJson(), C.Utf8)
        output.Out(LedgerComponent.Name + C.Separator + digest + C.Separator + out)
        return C.Ok
    }

    private static Flags(args: readonly string[]): Map<string, string> | null
    {
        const C = LedgerComponentCli
        const flags = new Map<string, string>()
        for (let i = 0; i < args.length; i += 2)
        {
            const name = args[i] as string
            const value = args[i + 1]
            if ((name !== C.FlagOut && name !== C.FlagDigest) || value === undefined || flags.has(name))
            {
                return null
            }
            flags.set(name, value)
        }
        return flags
    }
}
