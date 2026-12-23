import './ConstraintsPanel.css'

export type ConstraintView = {
  type: string
  strength: string
  valueText: string
  status: string
}

export function parseConstraints(value: unknown): ConstraintView[] | null {
  if (!Array.isArray(value)) {
    return null
  }

  const constraints: ConstraintView[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') {
      return null
    }
    if (
      !('type' in item) ||
      typeof item.type !== 'string' ||
      !('strength' in item) ||
      typeof item.strength !== 'string' ||
      !('valueText' in item) ||
      typeof item.valueText !== 'string' ||
      !('status' in item) ||
      typeof item.status !== 'string'
    ) {
      return null
    }
    constraints.push({
      type: item.type,
      strength: item.strength,
      valueText: item.valueText,
      status: item.status,
    })
  }
  return constraints
}

function typeLabel(type: string): string {
  const spaced = type.replaceAll('_', ' ')
  if (spaced.length === 0) {
    return spaced
  }
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

function strengthLabel(strength: string): string {
  if (strength === 'must') {
    return 'Must'
  }
  if (strength === 'prefer') {
    return 'Prefer'
  }
  return strength
}

function statusView(status: string): { text: string; className: string } {
  if (status === 'met') {
    return { text: 'Met', className: 'constraint-status constraint-status-met' }
  }
  if (status === 'not_met') {
    return {
      text: 'Not met',
      className: 'constraint-status constraint-status-not_met',
    }
  }
  return {
    text: 'Not verified',
    className: 'constraint-status constraint-status-not_verified',
  }
}

export function ConstraintsPanel({
  constraints,
}: {
  constraints: ConstraintView[]
}) {
  if (constraints.length === 0) {
    return null
  }

  return (
    <section className="constraints-panel">
      <h2>Constraints</h2>
      <ul aria-label="Constraints">
        {constraints.map((constraint, index) => {
          const status = statusView(constraint.status)
          return (
            <li key={`${index}-${constraint.type}-${constraint.valueText}`}>
              {typeLabel(constraint.type)} {strengthLabel(constraint.strength)}{' '}
              {constraint.valueText}{' '}
              <span className={status.className}>{status.text}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
