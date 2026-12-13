# Repository workflow

- Zu Beginn jeder Arbeitssession zuerst `git fetch origin` ausführen und den Zustand mit `git status` sowie `git rev-list --left-right --count HEAD...origin/main` vergleichen. So früh erkennen, ob der lokale Branch gegenüber GitHub vor oder zurück liegt oder abgewichen ist. Nicht automatisch pullen. Bei Abweichungen erst prüfen, bevor Änderungen beginnen, und fremde Arbeit erhalten.
- Änderungen dieser Aufgabe nach erfolgreicher Prüfung committen. Commit-Nachricht soll den Umfang klar benennen.
- Nach dem Commit den Branch-Abgleich prüfen und den Commit nach `origin` pushen. Pushfehler konkret melden.
- Vor Commit und Push den Diff prüfen und passende Tests ausführen. Bestehende Änderungen anderer Aufgaben erhalten.
