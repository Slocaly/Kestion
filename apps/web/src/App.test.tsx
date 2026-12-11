import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { App } from './App.tsx'

describe('app', () => {
  it('shows the app name', () => {
    expect.hasAssertions()

    render(<App />)

    expect(screen.getByRole('heading', { name: 'Kestion' })).toBeDefined()
  })
})
