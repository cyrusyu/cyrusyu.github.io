# `make` builds every resume version into pdf/. `make ev-battery` (or aerospace, hardware-product)
# builds one. `make watch V=ev-battery` rebuilds one on every save. `make clean` tidies build files.
VERSIONS := ev-battery aerospace hardware-product
LATEXMK := latexmk -pdf -interaction=nonstopmode -halt-on-error
SHARED := preamble.tex content.tex $(wildcard contact.tex)

all: $(VERSIONS)

$(VERSIONS): %: pdf/Cyrus_Yu_Resume_%.pdf

pdf/Cyrus_Yu_Resume_%.pdf: %.tex $(SHARED)
	@test -f contact.tex || echo "warning: contact.tex is missing, so the PDF has no phone or email (see preamble.tex)"
	$(LATEXMK) -outdir=build/$* $<
	@mkdir -p pdf && cp build/$*/$*.pdf $@
	@pages=$$(pdfinfo $@ 2>/dev/null | awk '/^Pages:/{print $$2}'); \
	  if [ -n "$$pages" ] && [ "$$pages" != 1 ]; then echo "warning: $@ has $$pages pages"; fi

watch:
	$(LATEXMK) -pvc -outdir=build/$(V) $(V).tex

clean:
	for v in $(VERSIONS); do latexmk -c -outdir=build/$$v $$v.tex; done

.PHONY: all $(VERSIONS) watch clean
