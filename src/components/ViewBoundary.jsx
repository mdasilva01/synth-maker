// Catches an error thrown by one view (a 3D view, the math panel) and shows
// a short note in its place, so one broken view can't take down the whole
// app (React removes everything when an error goes uncaught).
import { Component } from "react";

export class ViewBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error(`${this.props.name ?? "A view"} stopped working:`, error);
  }

  render() {
    if (this.state.failed) return <p className="no-webgl-note">{this.props.message ?? "This view couldn't be shown in this browser. Everything else still works."}</p>;
    return this.props.children;
  }
}
