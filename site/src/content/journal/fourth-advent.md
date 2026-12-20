---
title: The Sunday I thought I’d leaked an API key
summary: An alarm on the fourth Sunday of Advent, a key that turned out to be a decoration, and what I mean by error culture.
published: 2026-12-20
tags: [Security, Error culture]
draft: false
theme: advent
cover:
  image: ../../assets/journal/fourth-advent-cover.svg
  share: ../../assets/journal/fourth-advent-share.png
  alt: A golden key with a red alert badge hangs from a snowy fir branch, between Christmas baubles and above a small village at night.
evidence:
  - label: Public postmortem
    url: https://github.com/lukas-zech-software/everlast-lm/issues/270#issuecomment-7886233145
  - label: "Security issue #270"
    url: https://github.com/lukas-zech-software/everlast-lm/issues/270
  - label: "Remove the key · PR #268"
    url: https://github.com/lukas-zech-software/everlast-lm/pull/268
  - label: "Fix the fix · PR #269"
    url: https://github.com/lukas-zech-software/everlast-lm/pull/269
  - label: "Prevent a repeat · PR #271"
    url: https://github.com/lukas-zech-software/everlast-lm/pull/271
  - label: The documented exception
    url: https://github.com/lukas-zech-software/everlast-lm/commit/40b6c5ea11d97108842be8786ecfbc75a71a12b9
---

The fourth Sunday of Advent is supposed to be the quiet one. Christmas is only days away, and nobody is waiting for an answer from you.

I was on GitHub that morning, looking at Everlast LM, the AI research notebook I’ve been building. That’s where I came across a security alert I had never seen before. GitHub had found what looked like a Google API key in the project’s public code.

If you don’t work in software, think of an API key as a password that one program uses to identify itself to another. You keep it out of public view for the same reason you don’t tape your house key to the front door. Whoever finds it can let themselves in, and the bill may well come to you.

So this was it, my first worst-case security incident. Then I noticed the date.

<figure class="alert-card">
<div>
<p class="alert-title">Google API key found in public code</p>
<p>Security alert #1 for Everlast LM</p>
</div>
<p class="alert-age"><span>Open since</span> <strong>Tuesday</strong></p>
<figcaption>The alert, redrawn for this post.</figcaption>
</figure>

It was Sunday. Was the key real? Had somebody used it in the meantime? And why was I only finding out now?

## First, assume it’s real

There was a short moment of shock. Then I wrote to the coding agent I work with. This was near the top of my message:

> Treat this as a security issue. Try not to cover anything up.

And this came a few lines later, when I was clearly a little less composed:

> Remove that key from the file ASAP. Remove the key.

Yes, I said it twice.

The rest was a to-do list. Find out what the key opens. Replace it. Search the logs for anyone who might have used it. Work out how it got there and why nothing had stopped it. I also asked for a record of every step, because I wanted to turn this into an exercise in dealing with leaked secrets. At that point, I still thought the key was real.

About three minutes later, it was gone from the current version of the code. That helped, but it didn’t settle anything. Someone could have copied the key on Tuesday. We still had to find out what it unlocked.

## A key that opened nothing

Nothing, as it turned out.

Everlast LM has an automated test which makes sure that real keys never end up in its log files. To do its job, the test needs something that looks like a key. Ours contained a made-up one, and it was convincing enough to set off GitHub’s alarm. Google rejected it both times we checked, and a week’s worth of logs showed no sign of anyone using it.

In other words, we had put a fake key on public display to prove how careful we are with real ones. It was a Christmas decoration. Shiny, shaped like a key and connected to nothing.

I was relieved, and I could have closed the alert right there. But a real key would have taken exactly the same route.

<figure class="reaction">
<dl>
<div class="reaction-short"><dt>Until GitHub raised the alarm</dt><dd>4 seconds</dd></div>
<div class="reaction-long"><dt>Until I saw it</dt><dd>Almost 5 days</dd></div>
</dl>
<figcaption>Drawn to scale, the four seconds would be too small to see.</figcaption>
</figure>

The alarm itself had worked almost instantly. It just rang in an empty room. A later search of my inbox, the spam folder and the trash turned up no notification. Nothing was set up to stop the code from moving on either, so by Friday the key had reached the main version of the project.

That left me with something you rarely get. I had a real alarm, real gaps to close and no damage to clean up. It would have been a shame to waste it.

## The same mistake, on purpose

So we made the mistake again, this time in a throwaway project and with a freshly generated fake key.

We also made it harder to spot. One change added the key, and the next one took it out again. Anyone looking at the finished files would have seen nothing wrong, but the key was still sitting in the history. Then we tried to send it off.

<figure class="story-art">

![A wrapped present in a scanner on a conveyor belt. The scan shows a key inside, a red lamp is lit, and a snowman in a guard’s cap holds up a stop sign.](../../assets/journal/fourth-advent-scanner.svg)

<figcaption>Wrapping it up doesn’t help. The new check looks inside every change before it leaves.</figcaption>
</figure>

It didn’t get out. The new check stopped it before it left the computer.

Changes are now checked on my machine before they go out, and checked again before they can become part of the project. Security alerts are switched on in GitHub and by email. By twenty to two that afternoon, the original alert was closed and the whole story was written up in a [public postmortem](https://github.com/lukas-zech-software/everlast-lm/issues/270#issuecomment-7886233145).

That write-up includes a slip of my own. In the rush, I had asked for the first fix to go in immediately, and it went in before every check had finished. One of them failed, and the fix for the fix followed nine minutes later. It’s in the record because “try not to cover anything up” applies to me as well.

## What I mean by error culture

Errors happen wherever people get things done. That makes dealing with them a professional skill like any other, and one I think is worth practising. For me, it comes down to four steps.

<ol class="steps">
<li><strong>Assess</strong><p>How bad could it be, and what can’t wait? Until I knew better, the key was real.</p></li>
<li><strong>Act</strong><p>Do the urgent part first, and do it in the open. The key came out, then we checked the logs.</p></li>
<li><strong>Understand</strong><p>Look for the cause. The alarm had worked, but nobody heard it and nothing stopped the key.</p></li>
<li><strong>Learn</strong><p>Change something so it can’t happen the same way again. Then try to make it happen again.</p></li>
</ol>

You’ll notice that none of them is “find out whose fault it was”. If you look up who committed the fake key, you’ll find my name. That would have made for a very short investigation, and nobody would have learned anything from it.

<p class="pull">If there are never any errors, there’s probably no work getting done.</p>

I don’t think error culture is something you can announce. It grows when people look for the cause together, fix it and learn from it, without anyone pointing fingers. That’s when it becomes normal to say “I think something went wrong here” early, while it’s still easy to fix.

This time, a fake key cost me a few hours of a Sunday. In return, I got a full rehearsal for the real thing and several safeguards I didn’t have the day before. As early Christmas presents go, I’ll take it.

<figure class="story-art greeting">

![An Advent wreath with four burning candles. The golden key is tied to it with a red bow, as one decoration among the baubles.](../../assets/journal/fourth-advent-wreath.svg)

<figcaption><strong>Merry Christmas, and a happy New Year without any security incidents.</strong> And if an alarm does go off, may it turn out to be a decoration.</figcaption>
</figure>
