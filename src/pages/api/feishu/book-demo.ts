import { randomUUID } from 'node:crypto'
import type { NextApiRequest, NextApiResponse } from 'next'
import { bookDemoFormSchema, saveFormToFeishu } from '@/utilities/feishu'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (req.method !== 'POST') {
        res.status(405).json({ error: 'Method not allowed' })
        return
    }
    const parsed = bookDemoFormSchema.safeParse(req.body)
    if (!parsed.success || !parsed.data.name?.trim() || !parsed.data.company?.trim() ||
        (parsed.data.submissionId && parsed.data.annualBudget === undefined) ||
        ![parsed.data.phone, parsed.data.email, parsed.data.companyEmail].some((value) => value?.trim())) {
        res.status(400).json({ error: 'Invalid demo request' })
        return
    }

    try {
        await saveFormToFeishu(parsed.data, parsed.data.submissionId ?? randomUUID())
        res.status(200).json({ success: true })
    } catch (error: unknown) {
        console.error('Could not save demo request to Feishu CRM', {
            message: error instanceof Error ? error.message : 'Unknown error',
        })
        res.status(502).json({ error: 'Could not save the demo request. Please try again.' })
    }
}
