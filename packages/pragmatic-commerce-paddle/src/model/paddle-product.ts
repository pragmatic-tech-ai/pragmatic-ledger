import { PaddleFields } from './paddle-fields.js'

/** A Paddle product as the smoke check and the staff UI see it. */
export class PaddleProduct
{
    private static readonly Field = { Id: 'id', Name: 'name', Status: 'status' } as const

    public constructor(
        public readonly Id: string,
        public readonly Name: string,
        public readonly Status: string)
    {
    }

    public static Parse(data: unknown): PaddleProduct
    {
        const F = PaddleProduct.Field
        const fields = PaddleFields.Of(data)
        return new PaddleProduct(fields.Id(F.Id), fields.String(F.Name), fields.String(F.Status))
    }
}
