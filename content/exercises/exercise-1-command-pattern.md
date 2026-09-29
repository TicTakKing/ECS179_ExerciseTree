---
title: "Exercise 1: Command Pattern"
nodes: [design-patterns, engine-usage]
level: Unlocked
order: 1
---
> Sample exercise: replace this text with the real assignment.

## Overview

Route player input through command objects instead of acting on the character directly.

Reading: [Command Pattern](https://gameprogrammingpatterns.com/command.html) from *Game Programming Patterns*.

## Tasks

1. **Required implementation**: the core feature.
2. **Tests**: make the provided tests pass.
3. **Transfer task**: apply the pattern to a changed problem.
4. **Peer code review**: review a classmate's submission.

```gdscript
class_name Command
extends RefCounted

func execute(actor: Node) -> void:
	pass
```
