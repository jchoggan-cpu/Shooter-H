import { Component, type ReactNode } from 'react';

/** For 3D pictures a page can do without: if one fails (no download, no graphics), the page carries on without it. */
export class Quietly extends Component<{ children: ReactNode; onFail?: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail?.();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
