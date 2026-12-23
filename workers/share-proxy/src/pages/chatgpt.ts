/**
 * ChatGPT setup guide — splitcue.app/chatgpt
 *
 * Explains how to connect SplitCue to ChatGPT via the MCP server.
 * Linked from the in-app Connected Apps screen as a fallback; the primary
 * experience is the in-app setup sheet.
 */

import { renderPage, ctaBanner } from '../layout';

const MCP_URL = 'https://mcp.splitcue.app/mcp';

export function chatGptPage(): string {
  return renderPage(
    {
      title: 'Connect SplitCue to ChatGPT',
      description:
        'Let ChatGPT view your workouts, analyze your training, and create new interval sessions in SplitCue.',
      path: '/chatgpt',
    },
    `
    <section class="page-header">
      <h1>Connect SplitCue to ChatGPT</h1>
      <p>Let ChatGPT view your workouts, analyze your training, and build new sessions for you.</p>
    </section>

    <section class="section">
      <div class="prose">
        <h2>How it works</h2>
        <p>SplitCue connects to ChatGPT through an MCP (Model Context Protocol) server. Once connected, ChatGPT can read your run history and create workouts directly in your SplitCue library.</p>

        <h2>Setup in three steps</h2>
        <ol>
          <li>
            <strong>Open ChatGPT settings</strong><br>
            Go to <a href="https://chatgpt.com" rel="noopener">chatgpt.com</a>, open <strong>Settings</strong>, then <strong>Connected apps</strong>.
          </li>
          <li>
            <strong>Add SplitCue as an MCP server</strong><br>
            Tap <strong>Add</strong>, then paste this server URL:
            <div style="background: var(--card); border: 1px solid var(--card-border); border-radius: 10px; padding: 14px 18px; margin: 12px 0; font-family: monospace; font-size: 15px; word-break: break-all; user-select: all;">
              ${MCP_URL}
            </div>
          </li>
          <li>
            <strong>Verify your SplitCue account</strong><br>
            Enter the email you use with SplitCue. You'll receive a one-time code to confirm the connection.
          </li>
        </ol>

        <h2>What ChatGPT can do</h2>
        <ul>
          <li>View your completed workouts, pace, and heart rate data</li>
          <li>Analyze trends across your training history</li>
          <li>Create new interval workouts in your SplitCue library</li>
          <li>Compare workouts and track progress over time</li>
        </ul>

        <h2>Privacy and control</h2>
        <p>You choose what ChatGPT can access during setup. You can disconnect at any time from <strong>Settings → Connected Apps</strong> in the SplitCue app. Disconnecting immediately revokes access.</p>

        <h2>Try asking ChatGPT</h2>
        <ul>
          <li>"How did my run go this morning?"</li>
          <li>"Compare my last three interval workouts."</li>
          <li>"Build me a 30-minute tempo run with warmup and cooldown."</li>
          <li>"Based on my recent workouts, build me something for tomorrow."</li>
        </ul>
      </div>
    </section>

    ${ctaBanner('Your training, your way', 'SplitCue gives you real-time audio coaching, structured intervals, and AI-powered workouts.')}
    `,
  );
}
