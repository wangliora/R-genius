FROM rocker/r-ver:4.4.2
ENV HOME=/tmp TMPDIR=/tmp
WORKDIR /tmp
USER 65532:65532
ENTRYPOINT ["/usr/bin/timeout", "--kill-after=2s", "15s", "/bin/sh", "-ec", "cat > /tmp/submission.R; exec Rscript --vanilla /tmp/submission.R"]

