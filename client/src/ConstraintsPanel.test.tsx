import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import {
  ConstraintsPanel,
  parseConstraints,
  type ConstraintView,
} from './ConstraintsPanel.tsx'

const validConstraint: ConstraintView = {
  type: 'arrival_deadline',
  strength: 'must',
  valueText: '17:00',
  status: 'met',
}

describe('parseConstraints', () => {
  it('accepts a valid list, including an empty list', () => {
    expect(parseConstraints([])).toEqual([])
    expect(
      parseConstraints([
        validConstraint,
        {
          type: 'accessibility',
          strength: 'prefer',
          valueText: 'step-free entrance',
          status: 'not_verified',
          extra: 'ignored',
        },
      ]),
    ).toEqual([
      validConstraint,
      {
        type: 'accessibility',
        strength: 'prefer',
        valueText: 'step-free entrance',
        status: 'not_verified',
      },
    ])
  })

  it('rejects a non-array, a non-object item, and a missing string field', () => {
    expect(parseConstraints(null)).toBeNull()
    expect(parseConstraints({ type: 'arrival_deadline' })).toBeNull()
    expect(parseConstraints('constraints')).toBeNull()
    expect(parseConstraints([null])).toBeNull()
    expect(parseConstraints(['arrival_deadline'])).toBeNull()
    expect(
      parseConstraints([
        {
          strength: 'must',
          valueText: '17:00',
          status: 'met',
        },
      ]),
    ).toBeNull()
    expect(
      parseConstraints([
        {
          type: 'arrival_deadline',
          valueText: '17:00',
          status: 'met',
        },
      ]),
    ).toBeNull()
    expect(
      parseConstraints([
        {
          type: 'arrival_deadline',
          strength: 'must',
          status: 'met',
        },
      ]),
    ).toBeNull()
    expect(
      parseConstraints([
        {
          type: 'arrival_deadline',
          strength: 'must',
          valueText: '17:00',
        },
      ]),
    ).toBeNull()
    expect(
      parseConstraints([
        {
          type: 'arrival_deadline',
          strength: 'must',
          valueText: '17:00',
          status: 1,
        },
      ]),
    ).toBeNull()
  })
})

describe('ConstraintsPanel', () => {
  it('renders Met, Not met, and Not verified for the three statuses', () => {
    render(
      <ConstraintsPanel
        constraints={[
          { ...validConstraint, status: 'met' },
          {
            type: 'opening_hours',
            strength: 'prefer',
            valueText: 'open until 18:00',
            status: 'not_met',
          },
          {
            type: 'accessibility',
            strength: 'must',
            valueText: 'step-free entrance',
            status: 'not_verified',
          },
        ]}
      />,
    )

    expect(
      screen.getByRole('heading', { name: 'Constraints' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Constraints' })).toBeInTheDocument()
    expect(screen.getByText('Met')).toHaveClass(
      'constraint-status',
      'constraint-status-met',
    )
    expect(screen.getByText('Not met')).toHaveClass(
      'constraint-status',
      'constraint-status-not_met',
    )
    expect(screen.getByText('Not verified')).toHaveClass(
      'constraint-status',
      'constraint-status-not_verified',
    )
  })

  it('renders an unknown status as Not verified', () => {
    render(
      <ConstraintsPanel
        constraints={[{ ...validConstraint, status: 'maybe' }]}
      />,
    )

    expect(screen.getByText('Not verified')).toHaveClass(
      'constraint-status-not_verified',
    )
    expect(screen.queryByText('Met')).not.toBeInTheDocument()
    expect(screen.queryByText('maybe')).not.toBeInTheDocument()
  })

  it('renders nothing for an empty list', () => {
    const { container } = render(<ConstraintsPanel constraints={[]} />)

    expect(container).toBeEmptyDOMElement()
    expect(
      screen.queryByRole('heading', { name: 'Constraints' }),
    ).not.toBeInTheDocument()
  })

  it('formats type labels and Must or Prefer strengths', () => {
    render(
      <ConstraintsPanel
        constraints={[
          {
            type: 'arrival_deadline',
            strength: 'must',
            valueText: '17:00',
            status: 'met',
          },
          {
            type: 'opening_hours',
            strength: 'prefer',
            valueText: 'weekday mornings',
            status: 'not_verified',
          },
          {
            type: 'accessibility',
            strength: 'must',
            valueText: 'step-free entrance',
            status: 'not_verified',
          },
        ]}
      />,
    )

    expect(screen.getByText(/Arrival deadline/)).toBeInTheDocument()
    expect(screen.getByText(/Opening hours/)).toBeInTheDocument()
    expect(screen.getByText(/Accessibility/)).toBeInTheDocument()
    expect(screen.getAllByText(/Must/).length).toBeGreaterThan(0)
    expect(screen.getByText(/Prefer/)).toBeInTheDocument()
  })

  it('shows HTML-looking valueText as text', () => {
    const htmlValue = '<img src=x onerror=alert(1)>'
    render(
      <ConstraintsPanel
        constraints={[{ ...validConstraint, valueText: htmlValue }]}
      />,
    )

    expect(screen.getByText(htmlValue, { exact: false })).toBeInTheDocument()
    expect(document.querySelector('img')).toBeNull()
  })
})
