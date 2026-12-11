import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import App from './App.tsx'

it('shows the app name', () => {
  render(<App />)

  expect(screen.getByRole('heading', { name: 'Kestion' })).toBeDefined()
})
