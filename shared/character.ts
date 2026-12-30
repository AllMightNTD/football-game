import { z } from 'zod'

export const roles = ['goalkeeper', 'defender', 'striker'] as const
export const clipNames = ['idle', 'run', 'sprint', 'kick', 'pass', 'dive', 'celebrate', 'hit'] as const
export type ClipName = typeof clipNames[number]
const animations = z.strictObject({
  fps: z.literal(24),
  clips: z.record(z.enum(clipNames), z.strictObject({
    frames: z.number().int().min(8).max(240),
    speed: z.number().positive().max(4),
  })),
}).refine(({ clips }) => clips.run.frames === 24 && clips.sprint.frames < clips.run.frames
  && clips.sprint.frames / clips.sprint.speed < clips.run.frames / clips.run.speed,
{ message: 'Chạy cần 24 khung hình và nước rút phải có chu kỳ ngắn hơn chạy.' })
export type AnimationSpec = z.infer<typeof animations>
export type Role = typeof roles[number]
export const position: Record<Role, string> = {
  goalkeeper: 'Thủ môn', defender: 'Hậu vệ', striker: 'Tiền đạo',
}
export const skillNames = {
  powerShot: 'Sút xa', dribbleMagnet: 'Lướt bóng', diveTackle: 'Bay người', speedBurst: 'Tăng tốc',
}
const swatch = z.enum(['ink', 'cream', 'skin', 'red', 'jade', 'gold'])
const body = z.strictObject({
  height: z.number().min(1.4).max(2.1),
  shoulderWidth: z.number().min(0.32).max(0.62),
  legLength: z.number().min(0.54).max(1.08),
  headRatio: z.number().min(0.18).max(0.27),
}).refine(b => b.legLength >= b.height * 0.39 && b.legLength <= b.height * 0.49
  && b.legLength / b.height + b.headRatio <= 0.72,
{ message: 'Tỉ lệ chân và đầu không để đủ chỗ cho thân áo.' })
const preset = z.strictObject({
  role: z.enum(roles),
  bodyType: body,
  outfit: z.strictObject({
    shirt: z.enum(['tee', 'tank']), shirtColor: swatch,
    pants: z.enum(['shorts', 'cropped']), pantsColor: swatch, trim: swatch,
  }).refine(o => o.shirtColor !== o.trim, { message: 'Viền áo phải khác màu áo.' }),
  accessories: z.strictObject({
    conicalHat: z.boolean(), scarf: z.boolean(), sandals: z.boolean(),
    wristband: z.boolean(), gloves: z.boolean(),
  }),
  team: z.strictObject({
    color: swatch, number: z.number().int().min(1).max(99),
    displayName: z.string().trim().min(1).max(24),
  }),
  skills: z.array(z.enum(Object.keys(skillNames) as Array<keyof typeof skillNames>)).min(1).max(4)
    .refine(list => new Set(list).size === list.length, 'Kỹ năng bị trùng.'),
})

export const characterSpec = z.strictObject({
  version: z.literal(1),
  animations,
  palette: z.record(swatch, z.string().regex(/^#[\da-f]{6}$/i)),
  presets: z.array(preset).length(roles.length),
}).refine(spec => new Set(spec.presets.map(p => p.role)).size === roles.length,
  'Cần đúng một thủ môn, một hậu vệ và một tiền đạo.')

export type CharacterSpec = z.infer<typeof characterSpec>
export type Character = z.infer<typeof preset>
export interface CharacterModel extends Character {
  bones: number
  clips: number
  sha256: string
  bytes: number
  triangles: number
}
export interface CharacterCatalog {
  animations: AnimationSpec
  models: CharacterModel[]
  builtAt: string
  specHash: string
}
export interface BuildStatus {
  state: 'checking' | 'cached' | 'built' | 'fallback' | 'failed'
  message: string
  builtAt?: string
}
