import { readFile } from 'node:fs/promises'

/** Reads a one-line secret (an API key, a webhook secret) from a file. Failures name the file only: never its content
 *  and never the underlying error, which could carry either. */
export class PaddleSecretFile
{
    private static readonly Encoding = 'utf8'
    private static readonly UnreadableText = 'Cannot read the secret file: '
    private static readonly EmptyText = 'The secret file is empty: '

    public static async Read(path: string): Promise<string>
    {
        let text: string
        try
        {
            text = await readFile(path, PaddleSecretFile.Encoding)
        }
        catch
        {
            throw new Error(PaddleSecretFile.UnreadableText + path)
        }
        const value = text.trim()
        if (value.length === 0)
        {
            throw new Error(PaddleSecretFile.EmptyText + path)
        }
        return value
    }
}
