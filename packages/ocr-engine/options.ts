import { z } from 'zod'

export const ocrLanguages = {
  eng: 'English', hin: 'Hindi', spa: 'Spanish', fra: 'French', deu: 'German',
  ara: 'Arabic', chi_sim: 'Chinese (simplified)', tam: 'Tamil', tel: 'Telugu', ben: 'Bengali',
} as const
export const ocrOptions = z.object({
  languages: z.array(z.enum(Object.keys(ocrLanguages) as [keyof typeof ocrLanguages, ...(keyof typeof ocrLanguages)[]])).min(1).max(3).default(['eng']),
  rotation: z.coerce.number().pipe(z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)])).default(0),
  deskew: z.boolean().default(true),
  cleanup: z.boolean().default(false),
}).strict()
