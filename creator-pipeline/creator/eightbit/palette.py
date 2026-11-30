"""PARTVILLE's own 18-colour palette. Every pixel on screen comes from here."""
SKY0 = (20, 20, 43); SKY1 = (35, 38, 80); STAR = (242, 233, 201)
BLD0 = (46, 42, 79); BLD1 = (60, 63, 110); WINDOW = (245, 195, 91)
GROUND = (43, 74, 58); GROUND2 = (61, 107, 79)
INK = (11, 11, 20); WHITE = (244, 241, 230); GREY = (139, 143, 168)
STEEL = (184, 192, 208); STEEL_D = (108, 117, 144)
ORANGE = (240, 138, 60); RED = (217, 71, 63); TEAL = (79, 193, 182)
YELLOW = (255, 209, 102); PURPLE = (155, 107, 214); GREEN = (122, 209, 90)

NAMED = {"orange": ORANGE, "red": RED, "teal": TEAL, "yellow": YELLOW, "purple": PURPLE,
         "green": GREEN, "steel": STEEL, "grey": GREY, "white": WHITE}


def shade(c, k: float):
    return tuple(max(0, min(255, int(v * k))) for v in c)
