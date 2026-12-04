import { describe, expect, it } from 'vitest'
import {
  calculateProjectProgress,
  checkWbsWeightLimit,
  validateWbsTreeWeights,
  type WbsNodeLike,
} from '@/lib/project-calc'

describe('WBS weight validation & progress rollup', () => {
  const validTree: WbsNodeLike[] = [
    { id: '1', parentId: null, bobotPercent: '40.0000', progresAktual: '0.0000' },
    { id: '2', parentId: null, bobotPercent: '60.0000', progresAktual: '50.0000' },
    { id: '1.1', parentId: '1', bobotPercent: '50.0000', progresAktual: '100.0000' },
    { id: '1.2', parentId: '1', bobotPercent: '50.0000', progresAktual: '40.0000' },
  ]

  it('menerima penambahan bobot selama total sibling <= 100%', () => {
    const ok = checkWbsWeightLimit(validTree, '1', 0)
    expect(ok.ok).toBe(true)
    expect(ok.currentSum).toBe(100)

    const exceed = checkWbsWeightLimit(validTree, '1', 5)
    expect(exceed.ok).toBe(false)

    const editExisting = checkWbsWeightLimit(validTree, '1', 50, '1.1')
    expect(editExisting.ok).toBe(true)
    expect(editExisting.nextSum).toBe(100)
  })

  it('memvalidasi pohon WBS bertingkat harus total 100% per level', () => {
    expect(validateWbsTreeWeights(validTree).valid).toBe(true)

    const broken: WbsNodeLike[] = [
      { id: '1', parentId: null, bobotPercent: '40.0000', progresAktual: '0' },
      { id: '2', parentId: null, bobotPercent: '50.0000', progresAktual: '0' },
    ]
    const check = validateWbsTreeWeights(broken)
    expect(check.valid).toBe(false)
    expect(check.errors[0]).toContain('90.00%')
  })

  it('menghitung progres induk secara otomatis dari bobot anak', () => {
    const res = calculateProjectProgress(validTree)
    // Node 1 = (100*50 + 40*50)/100 = 70%
    expect(res.progressById.get('1')).toBe(70)
    // Overall = 70*0.40 + 50*0.60 = 28 + 30 = 58%
    expect(res.overallProgress).toBe(58)
  })
})
