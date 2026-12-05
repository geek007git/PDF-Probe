"""Build the synthetic DOCX used by the Word package round-trip tests."""

from io import BytesIO
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.style import WD_STYLE_TYPE
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor
from PIL import Image, ImageDraw


def make_fixture(destination: Path) -> None:
    document = Document()
    section = document.sections[0]
    section.left_margin = Inches(0.8)
    section.right_margin = Inches(0.9)
    section.header.paragraphs[0].text = "Synthetic review header"
    section.footer.paragraphs[0].text = "Fixture footer"
    style = document.styles.add_style("Fixture body", WD_STYLE_TYPE.PARAGRAPH)
    style.font.name = "Calibri"
    style.font.size = Pt(13)

    paragraph = document.add_paragraph(style="Fixture body")
    editable = paragraph.add_run("Quarterly report")
    editable.bold = True
    editable.font.color.rgb = RGBColor(36, 76, 229)
    paragraph.add_run(" · internal working copy").italic = True
    document.add_comment(editable, "Synthetic reviewer comment", author="Fixture reviewer")

    document.add_paragraph("Entry in a numbered list.", style="List Number")
    table = document.add_table(rows=2, cols=2)
    table.style = "Table Grid"
    table.cell(0, 0).merge(table.cell(0, 1)).text = "Merged heading"
    table.cell(1, 0).text = "Field name"
    table.cell(1, 1).text = "Field value"

    image = Image.new("RGB", (100, 48), "#244ce5")
    ImageDraw.Draw(image).rectangle((16, 12, 81, 35), fill="#e1e8ff")
    image_data = BytesIO()
    image.save(image_data, format="PNG")
    image_data.seek(0)
    document.add_picture(image_data, width=Inches(1.25))

    field = OxmlElement("w:fldSimple")
    field.set(qn("w:instr"), " PAGE ")
    run = OxmlElement("w:r")
    text = OxmlElement("w:t")
    text.text = "Field result"
    run.append(text)
    field.append(run)
    document.add_paragraph()._p.append(field)

    second = document.add_section(WD_SECTION.NEW_PAGE)
    second.left_margin = Inches(1.1)
    second.header.is_linked_to_previous = False
    second.header.paragraphs[0].text = "Second section header"
    document.add_paragraph("Second section text.")

    destination.parent.mkdir(parents=True, exist_ok=True)
    document.save(destination)


if __name__ == "__main__":
    make_fixture(Path(__file__).parent / "fixtures" / "word-layout.docx")
