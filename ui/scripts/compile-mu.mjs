// Compile every .mu under src/ to a sibling .mu.js via the mural CLI.
// Same approach as the platform admin console's scripts/compile-mu.mjs, except
// that in this npm workspace mural is hoisted to the repository root's
// node_modules, so the CLI is looked up there first (then ui/node_modules,
// should a version conflict ever un-hoist it). Compilation is per-file and
// order-independent, so one glob over src/ is enough. The generated .mu.js
// files are committed. The CLI path is realpath'd: the CLI only runs when its
// own resolved URL equals process.argv[1].
import { execFileSync } from 'node:child_process'
import { existsSync, globSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

class MuCompiler
{
    static CliRelativePath = '@pragmatic-tech-ai/mural/dist/tooling/cli.js'
    static SearchRoots = ['../../node_modules/', '../node_modules/']
    static SourceGlob = 'src/**/*.mu'
    static CompileVerb = 'compile'
    static LogPrefix = '[compile-mu]'
    static MissingCli = 'cannot find the mural CLI in:'
    static ListSeparator = ', '
    static NoSources = 'no .mu files found under src/'

    static Run()
    {
        const cli = MuCompiler.ResolveCli()
        if (cli === undefined)
        {
            process.exit(1)
        }
        const files = globSync(MuCompiler.SourceGlob)
        if (files.length === 0)
        {
            console.warn(MuCompiler.LogPrefix, MuCompiler.NoSources)
            return
        }
        execFileSync(process.execPath, [cli, MuCompiler.CompileVerb, ...files], { stdio: 'inherit' })
    }

    static ResolveCli()
    {
        const candidates = MuCompiler.SearchRoots.map(root => fileURLToPath(new URL(root + MuCompiler.CliRelativePath, import.meta.url)))
        for (const candidate of candidates)
        {
            if (existsSync(candidate))
            {
                return realpathSync(candidate)
            }
        }
        console.error(MuCompiler.LogPrefix, MuCompiler.MissingCli, candidates.join(MuCompiler.ListSeparator))
        return undefined
    }
}

// The class constants are fixed: freezing the class makes them read-only.
Object.freeze(MuCompiler)
MuCompiler.Run()
