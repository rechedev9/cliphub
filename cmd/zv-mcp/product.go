package main

import "github.com/modelcontextprotocol/go-sdk/mcp"

const productName = "SocialPro Studio"

func studioImplementation() *mcp.Implementation {
	return &mcp.Implementation{Name: "cliphub-studio", Title: productName, Version: version}
}
