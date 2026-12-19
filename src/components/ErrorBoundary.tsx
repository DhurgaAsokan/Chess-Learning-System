import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected application error occurred.',
    };
  }

  override render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      if (friendly.includes('permission-denied') || friendly.includes('Missing or insufficient permissions')) {
        friendly = 'Your session cannot access this record right now. Please sign in again or verify your account.';
      }
      return (
        <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-6 shadow-sm">
            <h2 className="text-xl font-semibold text-[#0F2A52] mb-2">
              Something went wrong
            </h2>
            <p className="text-sm text-[#475569] mb-5 leading-relaxed">{friendly}</p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.href = '/';
              }}
              className="px-4 py-2 bg-[#1E3A8A] text-[#FFFFFF] text-sm font-semibold rounded-lg hover:bg-[#0F2A52] transition-colors"
            >
              Return to Home
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
