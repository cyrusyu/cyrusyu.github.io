# Build the resume PDF with `make`; `make watch` rebuilds on every save; `make clean` removes build files.
NAME := cyrus-yu-resume
LATEXMK := latexmk -pdf -interaction=nonstopmode -halt-on-error

$(NAME).pdf: $(NAME).tex $(wildcard contact.tex)
	@test -f contact.tex || echo "warning: contact.tex is missing, so the PDF has no phone or email (see the top of $(NAME).tex)"
	$(LATEXMK) $<

watch:
	$(LATEXMK) -pvc $(NAME).tex

clean:
	latexmk -c

.PHONY: watch clean
