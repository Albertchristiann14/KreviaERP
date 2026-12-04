'use client'

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Card } from '@/components/ui/card'

export interface SimpleChartProps {
  title: string
  subtitle?: string
  type: 'line' | 'bar'
  unit: 'currency' | 'count' | 'percent'
  axisKey: string
  series: Array<{ key: string; label: string; color: string }>
  data: Array<Record<string, string | number>>
}

function formatAxisValue(value: number, unit: SimpleChartProps['unit']): string {
  if (unit === 'percent') return `${value}%`
  if (unit === 'currency') {
    if (value >= 1_000_000_000) return `Rp ${(value / 1_000_000_000).toFixed(1)} M`
    if (value >= 1_000_000) return `Rp ${(value / 1_000_000).toFixed(0)} jt`
    return `Rp ${value.toLocaleString('id-ID')}`
  }
  return value.toLocaleString('id-ID')
}

const axisStyle = {
  fontSize: 11,
  fill: '#64748B',
  fontFamily: 'Inter, sans-serif',
}

export function SimpleChart({
  title,
  subtitle,
  type,
  unit,
  axisKey,
  series,
  data,
}: SimpleChartProps) {
  return (
    <Card className="p-5">
      <div className="mb-4">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
      </div>

      <div className="h-[220px] w-full" role="img" aria-label={`Grafik ${title}`}>
        <ResponsiveContainer width="100%" height="100%">
          {type === 'line' ? (
            <LineChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -8 }}>
              <CartesianGrid stroke="#EEF2F7" vertical={false} />
              <XAxis dataKey={axisKey} tick={axisStyle} tickLine={false} axisLine={{ stroke: '#E2E8F0' }} />
              <YAxis
                tick={axisStyle}
                tickLine={false}
                axisLine={false}
                width={74}
                tickFormatter={(v: number) => formatAxisValue(v, unit)}
              />
              <Tooltip
                formatter={(value: number, name: string) => [formatAxisValue(value, unit), name]}
                contentStyle={{
                  borderRadius: 10,
                  border: '1px solid #E2E8F0',
                  boxShadow: '0 6px 16px -4px rgba(11,31,75,0.16)',
                  fontSize: 12,
                }}
              />
              {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
              {series.map((s) => (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={s.color}
                  strokeWidth={2}
                  dot={{ r: 3, fill: '#FFFFFF', strokeWidth: 2, stroke: s.color }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          ) : (
            <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -8 }}>
              <CartesianGrid stroke="#EEF2F7" vertical={false} />
              <XAxis dataKey={axisKey} tick={axisStyle} tickLine={false} axisLine={{ stroke: '#E2E8F0' }} />
              <YAxis
                tick={axisStyle}
                tickLine={false}
                axisLine={false}
                width={74}
                tickFormatter={(v: number) => formatAxisValue(v, unit)}
              />
              <Tooltip
                formatter={(value: number, name: string) => [formatAxisValue(value, unit), name]}
                contentStyle={{
                  borderRadius: 10,
                  border: '1px solid #E2E8F0',
                  boxShadow: '0 6px 16px -4px rgba(11,31,75,0.16)',
                  fontSize: 12,
                }}
              />
              {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
              {series.map((s) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  name={s.label}
                  fill={s.color}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={42}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </Card>
  )
}
