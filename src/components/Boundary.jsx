import { Component } from 'react'
import Brand from './Brand'
import { brandName } from '../brand'
export default class Boundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    document.title = 'Page unavailable | ' + brandName
  }
  render() {
    if (this.state.failed)
      return (
        <main className="state">
          <Brand />
          <h1>Something went wrong</h1>
          <p>Reload this page to try again.</p>
          <button className="button" onClick={() => location.reload()}>
            Reload page
          </button>
        </main>
      )
    return this.props.children
  }
}
