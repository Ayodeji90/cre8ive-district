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
        publishEnabled
        onPublish={onPublish}
      />,
    )

    expect(screen.getByTitle("Campus Kicks website preview").getAttribute("src")).toBe(
      "https://preview.example.com/",
    )
    fireEvent.click(screen.getByRole("button", { name: "Publish website" }))
    expect(onPublish).toHaveBeenCalledOnce()
  })

  it("hides publication and live states when publishing is disabled", () => {
    render(
      <BuildView
        context={{ business_name: "Campus Kicks" }}
        deployedUrl="https://live.example.com"
        previewUrl="https://preview.example.com"
      />,
    )

    expect(screen.getByText("Private preview")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Publish website" })).toBeNull()
    expect(screen.queryByRole("link", { name: /Visit site/ })).toBeNull()
    expect(screen.queryByText("Live")).toBeNull()
  })
})
