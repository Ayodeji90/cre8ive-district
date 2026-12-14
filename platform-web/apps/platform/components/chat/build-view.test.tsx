import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { BuildView } from "./build-view"

describe("BuildView publishing", () => {
  it("publishes the private preview and displays it ahead of an older live site", () => {
    const onPublish = vi.fn()
    render(
      <BuildView
        context={{ business_name: "Campus Kicks" }}
        deployedUrl="https://live.example.com"
        previewUrl="https://preview.example.com"
        onPublish={onPublish}
      />,
    )

    expect(screen.getByTitle("Campus Kicks website preview").getAttribute("src")).toBe(
      "https://preview.example.com/",
    )
    fireEvent.click(screen.getByRole("button", { name: "Publish website" }))
    expect(onPublish).toHaveBeenCalledOnce()
  })
})
