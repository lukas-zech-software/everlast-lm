---
title: The Sunday I thought I’d leaked an API key
summary: I went looking for a key to revoke. I ended up rehearsing the incident I hope I never have.
published: 2026-12-20
tags: [Security, Error culture]
draft: true
evidence:
  - label: Public postmortem
    url: https://github.com/lukas-zech-software/everlast-lm/issues/270#issuecomment-7886233145
  - label: "Security issue #270"
    url: https://github.com/lukas-zech-software/everlast-lm/issues/270
  - label: "Remove the fixture · PR #268"
    url: https://github.com/lukas-zech-software/everlast-lm/pull/268
  - label: "Fix the lint failure · PR #269"
    url: https://github.com/lukas-zech-software/everlast-lm/pull/269
  - label: "Prevent a repeat · PR #271"
    url: https://github.com/lukas-zech-software/everlast-lm/pull/271
  - label: The historical exception
    url: https://github.com/lukas-zech-software/everlast-lm/commit/40b6c5ea11d97108842be8786ecfbc75a71a12b9
---

On the fourth Sunday of Advent, five days before Christmas, I gave my coding agent the same instruction twice.

> Remove that key from the file ASAP. Remove the key.

GitHub had flagged a Google API key in the public repository for Everlast LM. For the first time on this project, I thought I was dealing with a worst-case security incident. Then I saw the date on the alert.

**Tuesday.**

Which key was it? What could someone have done with it in five days? And how on earth had I missed it?

Deleting a line of code wouldn’t take back a key someone had already copied. I asked the agent to find out what used it, rotate it as soon as possible and check the cloud logs. I also asked for a record of everything we did, including how the key had got there in the first place.

## The irony was hard to miss

We’d put a very convincing imitation of an API key in a public repository to test how well we could keep API keys out of log files.

As soon as I saw the file name, I wanted to say, “Oh, it’s just a test.” There was one small problem with that reasoning. A real key would have worked just as well.

We [removed all three copies](https://github.com/lukas-zech-software/everlast-lm/pull/268) and had the test generate its own example. Google rejected the original value both times the agent checked it. The suspiciously orderly sequence of letters and numbers was synthetic test data. There was no corresponding key to rotate. A week’s worth of cloud logs and usage data turned up no evidence of anyone using it.

What a relief. **I hadn’t leaked a real credential.**

I eventually closed the alert as “Used in tests”. I’m glad I waited.

## Four seconds and five days

There were four seconds between the timestamp on the original commit and the time GitHub opened the alert. By the time I noticed five days later, the code had passed through two pull requests and made it all the way to the main branch.

I kept coming back to one question. *If that key had been real, what would have happened differently?*

As far as I could tell, nothing.

That gave me a rare opportunity. I had a real alert, the exact commits that triggered it and a chance to practise the entire response without anybody’s credentials being at risk. I decided to see it through, right down to publishing the [postmortem](https://github.com/lukas-zech-software/everlast-lm/issues/270#issuecomment-7886233145).

I work with coding agents on Everlast LM. Usually, I describe what I want to happen and how we’ll know it works. This time I could give the agent a much more interesting assignment. *Replay Tuesday. Show me where we could have stopped this.*

We ran a standard secret scanner called Gitleaks against the original commits. It caught the test key in all three places. Then we tried something a little sneakier in a disposable repository. We committed a fake key, deleted it in the next commit and tried to push both. The file looked perfectly clean. The new check stopped the push.

That was the most satisfying part of the exercise for me. I could see the same mistake getting caught while it was still on my machine.

I subscribed to security alerts for the repository on GitHub and by email. We also [made the scan mandatory on pull requests](https://github.com/lukas-zech-software/everlast-lm/pull/271). If someone pushes from a machine without the local check, a finding will still be visible to the reviewer and block the merge.

## What I mean by error culture

There’s a small detail in the postmortem I’m glad we kept. In the rush to get the key out, I’d asked for an immediate merge. A few moments after it went through, another check failed. The replacement test code broke a lint rule. So there’s a [second pull request](https://github.com/lukas-zech-software/everlast-lm/pull/269) to fix the fix.

It’s easy to say “I’d have waited for all the checks” when you already know the key was fake. I have the record of what I actually asked for when I thought it was real. I’d rather learn from that.

My view is fairly simple. People who work make mistakes. If I never see a mistake, I start to wonder whether any work is getting done, or whether people feel comfortable telling me what went wrong.

The second possibility worries me much more.

When something goes wrong, I try to assess the risk, act on what can’t wait and then take the time to find and fix the cause. I want the person who spotted it to feel comfortable speaking up, especially if they’re also the person who made the mistake. If the first question is “Whose fault was it?”, I’ve just given everyone a good reason to keep quiet next time.

For me, the most useful way to end that conversation is to ask, “Can we try making the same mistake again, somewhere safe, and see whether our fix stops it?”

That Sunday, we did. The push failed. That’s what I mean by **error culture**.
