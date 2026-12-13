# Repository workflow

- Vor Änderungen GitHub mit `git fetch origin` abgleichen und `git status` sowie `git rev-list --left-right --count HEAD...origin/main` prüfen. Nicht automatisch pullen. Bei abweichenden Commits oder Konfliktrisiken zuerst prüfen und diese lösen, ohne fremde Arbeit zu überschreiben.
- Änderungen dieser Aufgabe nach erfolgreicher Prüfung committen. Commit-Nachricht soll den Umfang klar benennen.
- Nach dem Commit den Branch-Abgleich prüfen und den Commit nach `origin` pushen. Pushfehler konkret melden.
- Vor Commit und Push den Diff prüfen und passende Tests ausführen. Bestehende Änderungen anderer Aufgaben erhalten.
